import json
import time
from datetime import datetime, timezone

from fastapi import APIRouter, Depends

from svc import config, db, metrics
from svc.deps import api_error, current_user
from svc.ml import fallback, insights, llm, tenglish
from svc.schemas import AnswerCreate, InterviewCreate

router = APIRouter(tags=["interviews"])


def _question_payload(conn, row) -> dict:
    q = db.row_to_dict(row)
    claim = None
    if q.get("claim_id"):
        claim = db.row_to_dict(conn.execute("SELECT * FROM claims WHERE id = ?", (q["claim_id"],)).fetchone())
    return {
        "id": q["id"],
        "text": q["text"],
        "topic": q.get("topic"),
        "kind": q.get("kind"),
        "order_no": q["order_no"],
        "parent_question_id": q.get("parent_question_id"),
        "source": q.get("source") or "resume",
        "claim": claim,
    }


def _interview_public(interview: dict, total: int, answered: int) -> dict:
    return {
        "id": interview["id"],
        "resume_id": interview["resume_id"],
        "status": interview["status"],
        "type": interview["type"],
        "overall_score": interview.get("overall_score"),
        "created_at": interview["created_at"],
        "finished_at": interview.get("finished_at"),
        "model_version": interview.get("model_version"),
        "total_questions": total,
        "answered": answered,
    }


def _counts(conn, interview_id: str) -> tuple[int, int]:
    total = conn.execute("SELECT COUNT(*) AS n FROM questions WHERE interview_id = ?", (interview_id,)).fetchone()["n"]
    answered = conn.execute("SELECT COUNT(*) AS n FROM answers WHERE interview_id = ?", (interview_id,)).fetchone()["n"]
    return total, answered


@router.post("/interviews")
def create_interview(payload: InterviewCreate, user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        resume = conn.execute("SELECT * FROM resumes WHERE id = ? AND user_id = ?", (payload.resume_id, user["id"])).fetchone()
        if not resume:
            raise api_error(404, "not_found", "Upload a resume first.")
        day_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0).isoformat()
        used = conn.execute("SELECT COUNT(*) AS n FROM interviews WHERE user_id = ? AND created_at >= ?", (user["id"], day_start)).fetchone()["n"]
        if used >= config.DAILY_INTERVIEW_LIMIT:
            raise api_error(429, "rate_limited", f"You have used all {config.DAILY_INTERVIEW_LIMIT} mock interviews for today. Come back tomorrow.")
        claims = [db.row_to_dict(r) for r in conn.execute("SELECT * FROM claims WHERE resume_id = ? ORDER BY created_at, id", (payload.resume_id,)).fetchall()]
        # Learning loop: weakest claims (and anything touching a weak topic) come first,
        # and session difficulty follows the last three answers.
        claims = insights.prioritise_claims(conn, user["id"], claims)
        diff = insights.difficulty(conn, user["id"])
        parsed = db.row_to_dict(resume).get("parsed_json") or {}
        target_role = parsed.get("target_role") or user.get("target_role") or "the role"

        repo = None
        if payload.repo_id:
            repo_row = conn.execute(
                "SELECT * FROM github_repos WHERE id = ? AND user_id = ?", (payload.repo_id, user["id"])
            ).fetchone()
            if not repo_row:
                raise api_error(404, "not_found", "That indexed repository is not on your account. Index it again first.")
            repo = db.row_to_dict(repo_row)

        started = time.time()
        questions, engine, degraded = llm.make_questions(claims, target_role, repo)
        metrics.record(engine, (time.time() - started) * 1000)

        interview_id = db.new_id()
        summary_meta = {"difficulty": diff}
        if repo:
            summary_meta["repo"] = {"id": repo["id"], "full_name": repo["full_name"], "engine": repo.get("engine")}
        conn.execute(
            "INSERT INTO interviews (id, user_id, resume_id, type, status, overall_score, summary_json, model_version, repo_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
            (interview_id, user["id"], payload.resume_id, payload.type, "in_progress", None, json.dumps(summary_meta), engine, repo["id"] if repo else None, db.now()),
        )
        by_text = {c["text"]: c["id"] for c in claims}
        for i, q in enumerate(questions):
            claim_id = by_text.get(q.get("claim_text") or "")
            if claim_id is None and q.get("claim_text"):
                for text, cid in by_text.items():
                    if q["claim_text"] in text or text in q["claim_text"]:
                        claim_id = cid
                        break
            conn.execute(
                "INSERT INTO questions (id, interview_id, claim_id, parent_question_id, text, topic, kind, order_no, source, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
                (db.new_id(), interview_id, claim_id, None, q["text"], q.get("topic"), q.get("kind"), i + 1, q.get("source") or "resume", db.now()),
            )
        conn.commit()
        interview = db.row_to_dict(conn.execute("SELECT * FROM interviews WHERE id = ?", (interview_id,)).fetchone())
        first = conn.execute("SELECT * FROM questions WHERE interview_id = ? ORDER BY order_no LIMIT 1", (interview_id,)).fetchone()
        total, answered = _counts(conn, interview_id)
        return {
            "interview": _interview_public(interview, total, answered),
            "question": _question_payload(conn, first),
            "degraded": degraded,
            "difficulty": diff,
        }
    finally:
        conn.close()


@router.get("/interviews")
def list_interviews(user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        rows = conn.execute("SELECT * FROM interviews WHERE user_id = ? ORDER BY created_at DESC", (user["id"],)).fetchall()
        out = []
        for row in rows:
            interview = db.row_to_dict(row)
            total, answered = _counts(conn, interview["id"])
            out.append(_interview_public(interview, total, answered))
        return {"interviews": out}
    finally:
        conn.close()


@router.get("/interviews/{interview_id}")
def get_interview(interview_id: str, user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        row = conn.execute("SELECT * FROM interviews WHERE id = ? AND user_id = ?", (interview_id, user["id"])).fetchone()
        if not row:
            raise api_error(404, "not_found", "Interview not found.")
        interview = db.row_to_dict(row)
        answered_ids = {r["question_id"] for r in conn.execute("SELECT question_id FROM answers WHERE interview_id = ?", (interview_id,)).fetchall()}
        questions = [db.row_to_dict(r) for r in conn.execute("SELECT * FROM questions WHERE interview_id = ? ORDER BY order_no", (interview_id,)).fetchall()]
        next_q = next((q for q in questions if q["id"] not in answered_ids), None)
        total, answered = _counts(conn, interview_id)
        q_row = conn.execute("SELECT * FROM questions WHERE id = ?", (next_q["id"],)).fetchone() if next_q else None
        return {"interview": _interview_public(interview, total, answered), "question": _question_payload(conn, q_row) if q_row else None}
    finally:
        conn.close()


@router.post("/interviews/{interview_id}/answers")
def submit_answer(interview_id: str, payload: AnswerCreate, user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        interview_row = conn.execute("SELECT * FROM interviews WHERE id = ? AND user_id = ?", (interview_id, user["id"])).fetchone()
        if not interview_row:
            raise api_error(404, "not_found", "Interview not found.")
        interview = db.row_to_dict(interview_row)
        if interview["status"] != "in_progress":
            raise api_error(409, "finished", "This interview is already finished.")
        q_row = conn.execute("SELECT * FROM questions WHERE id = ? AND interview_id = ?", (payload.question_id, interview_id)).fetchone()
        if not q_row:
            raise api_error(404, "not_found", "Question not found in this interview.")
        question = db.row_to_dict(q_row)
        if conn.execute("SELECT id FROM answers WHERE question_id = ?", (question["id"],)).fetchone():
            raise api_error(409, "answered", "That question is already answered.")
        claim = db.row_to_dict(conn.execute("SELECT * FROM claims WHERE id = ?", (question["claim_id"],)).fetchone()) if question.get("claim_id") else None

        # F18 Tenglish: score the professional-English version, keep her own words.
        raw_text = payload.text
        scored_text = raw_text
        tenglish_meta = {"applied": False, "detected": tenglish.detected(raw_text), "engine": None, "degraded": False}
        if tenglish.should_convert(raw_text, payload.tenglish):
            converted, convert_engine, convert_degraded = tenglish.normalize(raw_text)
            scored_text = converted
            tenglish_meta = {
                "applied": not convert_degraded and converted.strip() != raw_text.strip(),
                "detected": tenglish.detected(raw_text),
                "engine": convert_engine,
                "degraded": convert_degraded,
            }

        started = time.time()
        result, engine, degraded = llm.evaluate_answer(question["text"], claim["text"] if claim else None, scored_text)
        metrics.record(engine, (time.time() - started) * 1000)

        answer_id = db.new_id()
        conn.execute(
            "INSERT INTO answers (id, question_id, interview_id, text, raw_text, normalized_json, rubric_scores_json, score, defense_status, confidence_score, feedback_json, model_version, attempt_no, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                answer_id, question["id"], interview_id, scored_text, raw_text, json.dumps(tenglish_meta), json.dumps(result["rubric"]), result["score"],
                result["defense_status"], result["confidence"],
                json.dumps({
                    "missing_concepts": result.get("missing_concepts", []),
                    "improved_phrasing": result.get("improved_phrasing"),
                    "reasoning": result.get("reasoning"),
                }),
                engine, 1, db.now(),
            ),
        )

        insights.update_topic_stats(conn, user["id"], question.get("topic"), result["score"])
        session_diff = (interview.get("summary_json") or {}).get("difficulty") or insights.difficulty(conn, user["id"])
        followup_cap = int(session_diff.get("followup_cap", config.MAX_FOLLOWUPS))
        root = question.get("parent_question_id") or question["id"]
        followups = conn.execute("SELECT COUNT(*) AS n FROM questions WHERE interview_id = ? AND parent_question_id = ?", (interview_id, root)).fetchone()["n"]
        session_followups = conn.execute("SELECT COUNT(*) AS n FROM questions WHERE interview_id = ? AND kind = 'followup'", (interview_id,)).fetchone()["n"]
        if (
            result["score"] < 60
            and followups < 1
            and session_followups < followup_cap
            and result.get("missing_concepts")
        ):
            missing = [str(c).strip() for c in result["missing_concepts"][:2] if str(c).strip()]
            quoted = " and ".join(f'"{m}"' for m in missing)
            follow_text = f"Your answer did not cover {quoted}. Stay on the same claim: what would you add, and how would you measure it?"
            conn.execute("UPDATE questions SET order_no = order_no + 1 WHERE interview_id = ? AND order_no > ?", (interview_id, question["order_no"]))
            conn.execute(
                "INSERT INTO questions (id, interview_id, claim_id, parent_question_id, text, topic, kind, order_no, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
                (db.new_id(), interview_id, question.get("claim_id"), root, follow_text, question.get("topic"), "followup", question["order_no"] + 1, db.now()),
            )
        conn.commit()

        answered_ids = {r["question_id"] for r in conn.execute("SELECT question_id FROM answers WHERE interview_id = ?", (interview_id,)).fetchall()}
        rows = conn.execute("SELECT * FROM questions WHERE interview_id = ? ORDER BY order_no", (interview_id,)).fetchall()
        next_row = next((r for r in rows if r["id"] not in answered_ids), None)
        total, answered = _counts(conn, interview_id)
        return {
            "evaluation": {
                "answer_id": answer_id, "rubric": result["rubric"], "score": result["score"],
                "defense_status": result["defense_status"], "confidence": result["confidence"],
                "missing_concepts": result.get("missing_concepts", []),
                "improved_phrasing": result.get("improved_phrasing"),
                "reasoning": result.get("reasoning"), "model_version": engine,
            },
            "question": _question_payload(conn, next_row) if next_row else None,
            "interview": _interview_public(interview, total, answered),
            "degraded": degraded,
            "tenglish": {**tenglish_meta, "original": raw_text, "scored_text": scored_text},
        }
    finally:
        conn.close()


@router.post("/interviews/{interview_id}/finish")
def finish_interview(interview_id: str, user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        row = conn.execute("SELECT * FROM interviews WHERE id = ? AND user_id = ?", (interview_id, user["id"])).fetchone()
        if not row:
            raise api_error(404, "not_found", "Interview not found.")
        interview = db.row_to_dict(row)
        answers = [db.row_to_dict(r) for r in conn.execute("SELECT * FROM answers WHERE interview_id = ? ORDER BY created_at", (interview_id,)).fetchall()]
        if not answers:
            raise api_error(409, "no_answers", "Answer at least one question before finishing.")
        overall = round(sum(a["score"] for a in answers) / len(answers), 1)
        counts = {"Strong": 0, "Shaky": 0, "At Risk": 0}
        for a in answers:
            counts[a.get("defense_status") or "Shaky"] = counts.get(a.get("defense_status") or "Shaky", 0) + 1
        axes = ("correctness", "depth", "clarity", "relevance")
        weakest = min(axes, key=lambda axis: sum((a.get("rubric_scores_json") or {}).get(axis, 0) for a in answers) / len(answers))
        summary = {"defense_counts": counts, "answered": len(answers), "weakest_axis": weakest, "engine": interview.get("model_version")}
        conn.execute(
            "UPDATE interviews SET status = 'completed', overall_score = ?, summary_json = ?, finished_at = ? WHERE id = ?",
            (overall, json.dumps(summary), db.now(), interview_id),
        )
        conn.commit()
        return {"interview_id": interview_id, "overall_score": overall, "summary": summary}
    finally:
        conn.close()


@router.get("/interviews/{interview_id}/report")
def interview_report(interview_id: str, user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        row = conn.execute("SELECT * FROM interviews WHERE id = ? AND user_id = ?", (interview_id, user["id"])).fetchone()
        if not row:
            raise api_error(404, "not_found", "Interview not found.")
        interview = db.row_to_dict(row)
        questions = [db.row_to_dict(r) for r in conn.execute("SELECT * FROM questions WHERE interview_id = ? ORDER BY order_no", (interview_id,)).fetchall()]
        answers = {a["question_id"]: db.row_to_dict(a) for a in conn.execute("SELECT * FROM answers WHERE interview_id = ?", (interview_id,)).fetchall()}
        items = []
        for q in questions:
            a = answers.get(q["id"])
            claim = db.row_to_dict(conn.execute("SELECT * FROM claims WHERE id = ?", (q["claim_id"],)).fetchone()) if q.get("claim_id") else None
            items.append({"question": q, "answer": a, "claim": claim})
        counts = {"Strong": 0, "Shaky": 0, "At Risk": 0}
        for a in answers.values():
            key = a.get("defense_status") or "Shaky"
            counts[key] = counts.get(key, 0) + 1
        scores = [a["score"] for a in answers.values()]
        return {
            "interview": interview,
            "items": items,
            "defense_counts": counts,
            "overall_score": interview.get("overall_score") or (round(sum(scores) / len(scores), 1) if scores else None),
            "model_version": interview.get("model_version") or fallback.MODEL_FALLBACK,
            "answered": len(answers),
            "total_questions": len(questions),
        }
    finally:
        conn.close()
