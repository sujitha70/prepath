"""Practice: targeted quizzes, timed mixed assessments and the weekly roadmap.

Spec F9-F11. The loop this closes:
  weak claims + weak topics -> quiz items grounded in those claims
  quiz result -> topic mastery -> readiness score -> roadmap order -> next quiz

Nothing is generated from generic trivia: each item quotes a claim the candidate
wrote, and the topic comes from the claim text or the weakest topics on record.
"""
import json
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends

from svc import config, db
from svc.deps import api_error, current_user
from svc.ml import insights, llm, quizzes
from svc.schemas import QuizAttemptCreate, QuizCreate

router = APIRouter(tags=["practice"])

ASSESSMENT_MINUTES = 10
ASSESSMENT_ITEMS = 8
TOPIC_ITEMS = 5
WEEKLY_PLAN_WEEKS = 4

GUIDES = {
    "metric": "Lead with the number, then how you measured it, then the baseline. Interviewers test the method, not the figure.",
    "vague": "Replace 'helped with' with the exact thing you built and the result it produced.",
    "tool": "Name the trade-off you accepted and one limitation you hit. That is what separates use from a tutorial.",
    "plain": "Every claim needs a result. Decide now which number proves this line.",
}


def _claims(conn, resume_id: str) -> list[dict]:
    rows = conn.execute("SELECT * FROM claims WHERE resume_id = ? ORDER BY created_at, id", (resume_id,)).fetchall()
    out = []
    for row in rows:
        claim = db.row_to_dict(row)
        claim["topic"] = quizzes.topic_for_claim(claim.get("text") or "")
        claim["kind"] = quizzes._claim_kind(claim.get("text") or "")
        out.append(claim)
    return out


def _latest_resume(conn, user_id: str):
    row = conn.execute("SELECT * FROM resumes WHERE user_id = ? ORDER BY version DESC LIMIT 1", (user_id,)).fetchone()
    return db.row_to_dict(row) if row else None


def _target_role(resume: dict | None, user: dict) -> str:
    parsed = (resume or {}).get("parsed_json") or {}
    return parsed.get("target_role") or user.get("target_role") or "the role you are targeting"


def _topic_stats(conn, user_id: str) -> dict:
    rows = conn.execute("SELECT * FROM topic_stats WHERE user_id = ?", (user_id,)).fetchall()
    out = {}
    for row in rows:
        avg = row["total_score"] / max(1, row["attempts"])
        out[row["topic"]] = {"attempts": row["attempts"], "average": round(avg, 1)}
    return out


def _weak_topics(conn, user_id: str, resume: dict | None) -> list[dict]:
    """Rank the topics worth practising: low mastery first, then claim pressure."""
    stats = _topic_stats(conn, user_id)
    claims = _claims(conn, resume["id"]) if resume else []
    by_topic: dict[str, dict] = {}
    for claim in claims:
        topic = claim["topic"]
        entry = by_topic.setdefault(topic, {"topic": topic, "claims": 0, "at_risk": 0, "shaky": 0, "sample": claim["text"]})
        entry["claims"] += 1
        if claim.get("defense_status") == "At Risk":
            entry["at_risk"] += 1
        elif claim.get("defense_status") == "Shaky":
            entry["shaky"] += 1

    for topic, stat in stats.items():
        entry = by_topic.setdefault(topic, {"topic": topic, "claims": 0, "at_risk": 0, "shaky": 0, "sample": None})
        entry["mastery"] = stat["average"]
        entry["attempts"] = stat["attempts"]

    ranked = []
    for entry in by_topic.values():
        mastery = entry.get("mastery")
        pressure = entry["at_risk"] * 3 + entry["shaky"] * 2 + entry["claims"]
        # Unmeasured topics with claims rank between shaky and solid mastery.
        score = (mastery if mastery is not None else 60) - pressure * 2
        entry["priority"] = round(score, 1)
        entry["label"] = quizzes.display_topic(entry["topic"])
        entry["level"] = (
            "weak" if mastery is not None and mastery < 55 else
            "shaky" if (mastery is not None and mastery < 75) or entry["at_risk"] or entry["shaky"] else
            "untested" if mastery is None else "solid"
        )
        ranked.append(entry)
    ranked.sort(key=lambda e: (e["priority"], -(e["at_risk"] * 3 + e["shaky"] * 2)))
    return ranked


def _quiz_average(conn, user_id: str):
    row = conn.execute("SELECT AVG(score) AS avg, COUNT(*) AS n FROM quiz_attempts WHERE user_id = ?", (user_id,)).fetchone()
    if not row or not row["n"]:
        return None, 0
    return round(row["avg"], 1), row["n"]


def _as_dict(value) -> dict:
    """db.row_to_dict already parses JSON columns; sqlite and Postgres can differ."""
    if isinstance(value, dict):
        return value
    if isinstance(value, str) and value:
        try:
            return json.loads(value)
        except Exception:
            return {}
    return {}


def _public_quiz(row: dict, items: list[dict]) -> dict:
    return {
        "id": row["id"],
        "topic": row["topic"],
        "topic_label": quizzes.display_topic(row["topic"]),
        "type": row["type"],
        "engine": _as_dict(row.get("questions_json")).get("engine"),
        "created_at": row["created_at"],
        "expires_at": row.get("expires_at"),
        "question_count": len(items),
        "questions": [
            {
                "id": item["id"],
                "topic": item.get("topic"),
                "claim_id": item.get("claim_id"),
                "claim_text": item.get("claim_text"),
                "skill": item.get("skill"),
                "question": item["question"],
                "options": item["options"],
            }
            for item in items
        ],
    }


def _load_quiz(conn, quiz_id: str, user_id: str):
    row = conn.execute("SELECT * FROM quizzes WHERE id = ? AND user_id = ?", (quiz_id, user_id)).fetchone()
    if not row:
        raise api_error(404, "not_found", "Quiz not found.")
    record = db.row_to_dict(row)
    payload = _as_dict(record.get("questions_json"))
    return record, payload


@router.get("/practice")
def practice_overview(user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        resume = _latest_resume(conn, user["id"])
        weak = _weak_topics(conn, user["id"], resume)
        quiz_avg, attempts = _quiz_average(conn, user["id"])
        recent_rows = conn.execute(
            "SELECT q.id, q.topic, q.type, a.score, a.created_at FROM quiz_attempts a JOIN quizzes q ON q.id = a.quiz_id WHERE a.user_id = ? ORDER BY a.created_at DESC LIMIT 6",
            (user["id"],),
        ).fetchall()
        open_rows = conn.execute(
            "SELECT id, topic, type, created_at, expires_at FROM quizzes WHERE user_id = ? ORDER BY created_at DESC LIMIT 3",
            (user["id"],),
        ).fetchall()
        return {
            "has_resume": bool(resume),
            "target_role": _target_role(resume, user),
            "weak_topics": weak[:6],
            "quiz_average": quiz_avg,
            "quiz_attempts": attempts,
            "recent": [db.row_to_dict(r) for r in recent_rows],
            "recent_quizzes": [db.row_to_dict(r) for r in open_rows],
            "engine": llm.engine_label(),
            "llm_configured": llm.available(),
            "assessment": {"minutes": ASSESSMENT_MINUTES, "questions": ASSESSMENT_ITEMS},
        }
    finally:
        conn.close()


@router.post("/quizzes")
def create_quiz(payload: QuizCreate, user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        resume = _latest_resume(conn, user["id"])
        if not resume:
            raise api_error(409, "no_resume", "Upload and score a resume first. Quizzes are built from your own claims.")
        claims = _claims(conn, resume["id"])
        if not claims:
            raise api_error(409, "no_claims", "No claims extracted yet. Re-score your resume, then try again.")

        kind = payload.type or "topic"
        if kind not in ("topic", "mixed", "assessment"):
            raise api_error(422, "bad_type", "Quiz type must be topic, mixed or assessment.")

        if payload.topic:
            topic = payload.topic.strip()[:60]
        else:
            weak = _weak_topics(conn, user["id"], resume)
            topic = (weak[0]["topic"] if weak else None) or quizzes.topic_for_claim(claims[0]["text"])

        if kind == "assessment":
            count = ASSESSMENT_ITEMS
            topic = "mixed assessment"
        elif kind == "mixed":
            count = max(4, min(8, payload.count or 6))
        else:
            count = max(3, min(8, payload.count or TOPIC_ITEMS))

        # Ground the items: claims on this topic first, then the weakest claims.
        if kind == "topic":
            on_topic = [c for c in claims if c["topic"].lower() == topic.lower()]
            others = sorted(
                [c for c in claims if c["topic"].lower() != topic.lower()],
                key=lambda c: 0 if c.get("defense_status") == "At Risk" else (1 if c.get("defense_status") == "Shaky" else 2),
            )
            pool = (on_topic or others)[:8] or claims[:8]
            solid = [c for c in pool if len(c["text"] or "") >= 20]
            pool = solid or pool
        else:
            weak = _weak_topics(conn, user["id"], resume)
            priority_topics = [w["topic"].lower() for w in weak[:5]]
            ordered = sorted(
                claims,
                key=lambda c: (
                    priority_topics.index(c["topic"].lower()) if c["topic"].lower() in priority_topics else 99,
                    0 if c.get("defense_status") == "At Risk" else (1 if c.get("defense_status") == "Shaky" else 2),
                ),
            )
            pool = ordered[:8]
            solid = [c for c in pool if len(c["text"] or "") >= 20]
            pool = solid or pool

        items, engine, degraded = quizzes.generate_quiz(topic, pool, _target_role(resume, user), count)
        quiz_id = db.new_id()
        now = datetime.now(timezone.utc)
        expires = (now + timedelta(minutes=ASSESSMENT_MINUTES)).isoformat() if kind == "assessment" else None
        stored = {
            "engine": engine,
            "degraded": degraded,
            "target_role": _target_role(resume, user),
            "resume_id": resume["id"],
            "items": items,
        }
        conn.execute(
            "INSERT INTO quizzes (id, user_id, topic, type, questions_json, expires_at, created_at) VALUES (?,?,?,?,?,?,?)",
            (quiz_id, user["id"], topic, kind, json.dumps(stored), expires, now.isoformat()),
        )
        conn.commit()
        row = db.row_to_dict(conn.execute("SELECT * FROM quizzes WHERE id = ?", (quiz_id,)).fetchone())
        quiz = _public_quiz(row, items)
        quiz["engine"] = engine
        quiz["degraded"] = degraded
        return {"quiz": quiz}
    finally:
        conn.close()


@router.get("/quizzes")
def list_quizzes(user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        rows = conn.execute(
            """SELECT q.id, q.topic, q.type, q.created_at, q.expires_at,
                      (SELECT MAX(score) FROM quiz_attempts a WHERE a.quiz_id = q.id) AS score,
                      (SELECT COUNT(*) FROM quiz_attempts a WHERE a.quiz_id = q.id) AS attempts
               FROM quizzes q WHERE q.user_id = ? ORDER BY q.created_at DESC LIMIT 20""",
            (user["id"],),
        ).fetchall()
        return {"quizzes": [db.row_to_dict(r) for r in rows]}
    finally:
        conn.close()


@router.get("/quizzes/{quiz_id}")
def get_quiz(quiz_id: str, user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        record, payload = _load_quiz(conn, quiz_id, user["id"])
        quiz = _public_quiz(record, payload.get("items") or [])
        quiz["engine"] = payload.get("engine")
        return {"quiz": quiz}
    finally:
        conn.close()


@router.post("/quizzes/{quiz_id}/attempts")
def submit_attempt(quiz_id: str, payload: QuizAttemptCreate, user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        record, stored = _load_quiz(conn, quiz_id, user["id"])
        if record.get("expires_at") and datetime.fromisoformat(record["expires_at"]) < datetime.now(timezone.utc):
            raise api_error(409, "expired", "That assessment window closed. Start a new one.")
        items = stored.get("items") or []
        if not items:
            raise api_error(409, "empty", "That quiz has no items.")

        choices = {str(a.item_id): a.choice for a in payload.answers}
        by_topic: dict[str, list[bool]] = {}
        graded = []
        for item in items:
            choice = choices.get(str(item["id"]))
            correct = choice is not None and int(choice) == int(item["correct_index"])
            by_topic.setdefault(item.get("topic") or record["topic"], []).append(correct)
            graded.append({
                "id": item["id"],
                "topic": item.get("topic"),
                "claim_text": item.get("claim_text"),
                "question": item["question"],
                "correct": correct,
                "correct_index": item["correct_index"],
                "your_choice": choice,
                "explanation": item.get("explanation"),
            })

        answered = sum(1 for g in graded if g["your_choice"] is not None)
        score = round(100 * sum(1 for g in graded if g["correct"]) / len(graded), 1)

        before = {t: (sum(1 for v in vals if v) / len(vals)) for t, vals in by_topic.items()}
        previous = _topic_stats(conn, user["id"])
        for topic, results in by_topic.items():
            topic_score = round(100 * sum(1 for r in results if r) / len(results), 1)
            insights.update_topic_stats(conn, user["id"], topic, topic_score)
            level = "weak" if topic_score < 55 else ("shaky" if topic_score < 75 else "solid")
            row = conn.execute("SELECT * FROM weak_topics WHERE user_id = ? AND topic = ?", (user["id"], topic)).fetchone()
            if row:
                conn.execute("UPDATE weak_topics SET level = ?, last_tested_at = ? WHERE id = ?", (level, db.now(), row["id"]))
            else:
                conn.execute(
                    "INSERT INTO weak_topics (id, user_id, topic, level, last_tested_at, created_at) VALUES (?,?,?,?,?,?)",
                    (db.new_id(), user["id"], topic, level, db.now(), db.now()),
                )

        attempt_id = db.new_id()
        conn.execute(
            "INSERT INTO quiz_attempts (id, quiz_id, user_id, answers_json, score, created_at) VALUES (?,?,?,?,?,?)",
            (attempt_id, quiz_id, user["id"], json.dumps(graded), score, db.now()),
        )
        conn.commit()

        quiz_avg, attempts = _quiz_average(conn, user["id"])
        mastery = insights.mastery(conn, user["id"])
        mastery_by_topic = {m["topic"].lower(): m for m in mastery}
        delta = []
        for topic in by_topic:
            now_mastery = mastery_by_topic.get(topic.lower())
            was = previous.get(topic, {}).get("average")
            delta.append({
                "topic": topic,
                "quiz_score": round(before[topic] * 100, 1),
                "mastery_before": was,
                "mastery_now": now_mastery["average"] if now_mastery else None,
                "level": now_mastery["level"] if now_mastery else None,
            })

        return {
            "attempt": {"id": attempt_id, "quiz_id": quiz_id, "score": score, "answered": answered, "total": len(graded)},
            "results": graded,
            "topics": delta,
            "quiz_average": quiz_avg,
            "quiz_attempts": attempts,
            "mastery": mastery,
        }
    finally:
        conn.close()


def _build_plan(conn, user: dict, resume: dict | None, target_role: str) -> list[dict]:
    weak = _weak_topics(conn, user["id"], resume)
    topics = [w["topic"] for w in weak if w["topic"]][:6]
    if not topics:
        topics = ["general"]
    ordered = quizzes.order_topics(topics)

    existing = {r["topic"]: db.row_to_dict(r) for r in conn.execute("SELECT * FROM roadmap_steps WHERE user_id = ?", (user["id"],)).fetchall()}
    plan = []
    for index, topic in enumerate(ordered):
        entry = next((w for w in weak if w["topic"] == topic), {"topic": topic, "claims": 0, "at_risk": 0, "shaky": 0, "mastery": None})
        week_no = min(WEEKLY_PLAN_WEEKS, index // 2 + 1)
        claim_rows = [c for c in (_claims(conn, resume["id"]) if resume else []) if c["topic"] == topic][:3]
        why_bits = []
        if entry.get("at_risk"):
            why_bits.append(f"{entry['at_risk']} at-risk claim(s)")
        if entry.get("shaky"):
            why_bits.append(f"{entry['shaky']} shaky claim(s)")
        if entry.get("mastery") is not None:
            why_bits.append(f"{round(entry['mastery'])}% mastery")
        if not why_bits:
            why_bits.append("not tested yet")
        step = {
            "topic": topic,
            "label": quizzes.display_topic(topic),
            "week_no": week_no,
            "why": " · ".join(why_bits),
            "level": entry.get("level", "untested"),
            "claims": [c["text"][:180] for c in claim_rows],
            "guide": GUIDES.get((claim_rows[0]["kind"] if claim_rows else "plain"), GUIDES["plain"]),
            "resources": quizzes.resources_for(topic),
            "actions": [
                {"label": f"Take the {topic} quiz", "kind": "quiz", "topic": topic},
                {"label": "Practise one interview question on this claim", "kind": "interview"},
            ],
            "status": existing.get(topic, {}).get("status") or "todo",
        }
        plan.append(step)
        if topic in existing:
            conn.execute("UPDATE roadmap_steps SET week_no = ? WHERE id = ?", (week_no, existing[topic]["id"]))
        else:
            conn.execute(
                "INSERT INTO roadmap_steps (id, user_id, topic, week_no, status, created_at) VALUES (?,?,?,?,?,?)",
                (db.new_id(), user["id"], topic, week_no, "todo", db.now()),
            )
    conn.commit()
    return plan


@router.get("/roadmap")
def get_roadmap(user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        resume = _latest_resume(conn, user["id"])
        target_role = _target_role(resume, user)
        plan = _build_plan(conn, user, resume, target_role)
        quiz_avg, attempts = _quiz_average(conn, user["id"])
        weeks = []
        for week_no in range(1, WEEKLY_PLAN_WEEKS + 1):
            steps = [s for s in plan if s["week_no"] == week_no]
            if steps:
                weeks.append({"week_no": week_no, "steps": steps})
        return {
            "target_role": target_role,
            "weeks": weeks,
            "has_resume": bool(resume),
            "quiz_average": quiz_avg,
            "quiz_attempts": attempts,
            "mastery": insights.mastery(conn, user["id"]),
            "difficulty": insights.difficulty(conn, user["id"]),
            "engine": llm.engine_label(),
            "note": "Ordered by your weakest topics and claim pressure. It re-orders itself after every quiz and interview.",
        }
    finally:
        conn.close()


@router.post("/roadmap/{topic}/status")
def set_step_status(topic: str, payload: dict, user: dict = Depends(current_user)):
    status = str((payload or {}).get("status") or "").strip()
    if status not in ("todo", "doing", "done"):
        raise api_error(422, "bad_status", "Status must be todo, doing or done.")
    conn = db.connect()
    try:
        row = conn.execute("SELECT * FROM roadmap_steps WHERE user_id = ? AND topic = ?", (user["id"], topic)).fetchone()
        if not row:
            raise api_error(404, "not_found", "No roadmap step for that topic.")
        conn.execute("UPDATE roadmap_steps SET status = ? WHERE id = ?", (status, row["id"]))
        conn.commit()
        return {"ok": True, "topic": topic, "status": status}
    finally:
        conn.close()
