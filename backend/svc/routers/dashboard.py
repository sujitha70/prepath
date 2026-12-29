from datetime import datetime, timezone

from fastapi import APIRouter, Depends

from svc import config, db
from svc.deps import current_user
from svc.ml import insights, llm

router = APIRouter(tags=["dashboard"])

WEIGHTS = {"resume": 0.25, "interview": 0.5, "quiz": 0.25}


@router.get("/dashboard")
def dashboard(user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        resume_row = conn.execute("SELECT * FROM resumes WHERE user_id = ? ORDER BY version DESC LIMIT 1", (user["id"],)).fetchone()
        resume = db.row_to_dict(resume_row) if resume_row else None
        claims = []
        suggestions = []
        if resume:
            claims = [db.row_to_dict(r) for r in conn.execute("SELECT * FROM claims WHERE resume_id = ? ORDER BY created_at, id", (resume["id"],)).fetchall()]
            suggestions = [db.row_to_dict(r) for r in conn.execute("SELECT * FROM suggestions WHERE resume_id = ? ORDER BY created_at, id", (resume["id"],)).fetchall()]

        interview_row = conn.execute(
            "SELECT * FROM interviews WHERE user_id = ? ORDER BY created_at DESC LIMIT 1", (user["id"],)
        ).fetchone()
        interview = db.row_to_dict(interview_row) if interview_row else None
        answered = 0
        if interview:
            answered = conn.execute("SELECT COUNT(*) AS n FROM answers WHERE interview_id = ?", (interview["id"],)).fetchone()["n"]

        day_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0).isoformat()
        interviews_today = conn.execute(
            "SELECT COUNT(*) AS n FROM interviews WHERE user_id = ? AND created_at >= ?", (user["id"], day_start)
        ).fetchone()["n"]
        interviews_left = max(0, config.DAILY_INTERVIEW_LIMIT - interviews_today)

        quiz_row = conn.execute(
            "SELECT AVG(score) AS avg FROM quiz_attempts WHERE user_id = ?", (user["id"],)
        ).fetchone()
        quiz_avg = round(quiz_row["avg"], 1) if quiz_row and quiz_row["avg"] is not None else None

        resume_score = resume["score"] if resume else None
        interview_score = interview["overall_score"] if interview and interview["status"] == "completed" else None
        readiness = round(
            WEIGHTS["resume"] * (resume_score or 0)
            + WEIGHTS["interview"] * (interview_score or 0)
            + WEIGHTS["quiz"] * (quiz_avg or 0)
        )

        shaky = [c for c in claims if c["defense_status"] == "Shaky"]
        risky = [c for c in claims if c["defense_status"] == "At Risk"]
        focus = (risky + shaky)[:4]

        if not resume:
            next_step = {"kind": "upload", "title": "Upload your resume", "body": "Step 1 of 5. Drop a PDF or DOCX and PrepPath extracts every claim you will have to defend.", "cta": "Upload resume", "href": "/start"}
        elif not interview:
            next_step = {"kind": "interview", "title": "Take your first mock interview", "body": f"Defend your strongest claims ({len(claims)} extracted, 8 questions, about 15 minutes).", "cta": "Start AI mock interview", "href": f"/interview/new?resume={resume['id']}"}
        elif interview["status"] == "in_progress":
            next_step = {"kind": "continue", "title": "Finish your mock interview", "body": f"You answered {answered} of the questions in session #{interview['id'][:4]}.", "cta": "Continue interview", "href": f"/interview/{interview['id']}"}
        elif quiz_avg is None:
            next_step = {"kind": "quiz", "title": "Take your first topic quiz", "body": f"Your weakest claims are ready: {len(shaky)} shaky and {len(risky)} at risk. Five questions, instant explanations.", "cta": "Start a quiz", "href": "/practice"}
        elif interviews_left == 0:
            next_step = {"kind": "limit", "title": f"You have used all {config.DAILY_INTERVIEW_LIMIT} mock interviews today", "body": "Interviews reset at midnight UTC. Until then, close the loop on a weak claim with practice.", "cta": "Open practice", "href": "/practice"}
        else:
            next_step = {"kind": "practice", "title": "Work your weakest claims", "body": f"{len(risky)} at-risk and {len(shaky)} shaky claims are still open. One quiz closes the loop.", "cta": "Open practice", "href": "/practice"}

        journey = [
            {"key": "resume", "label": "Resume scored", "done": bool(resume), "current": bool(resume) and not interview, "meta": f"{round(resume_score)}" if resume_score is not None else None},
            {"key": "interview", "label": "Mock interview", "done": bool(interview and interview["status"] == "completed"), "current": bool(resume) and (not interview or interview["status"] == "in_progress"), "meta": f"{round(interview_score)}" if interview_score is not None else None},
            {"key": "quiz", "label": "Weak-topic quizzes", "done": quiz_avg is not None, "current": False, "meta": f"{quiz_avg}" if quiz_avg is not None else "Phase 2"},
            {"key": "jobs", "label": "Matching jobs (60%+)", "done": False, "current": False, "meta": "Phase 3"},
        ]

        return {
            "readiness": readiness,
            "weights": {"resume": 25, "interview": 50, "quiz": 25},
            "resume": {
                "id": resume["id"], "score": resume_score, "version": resume["version"],
                "claims_count": len(claims), "suggestions_pending": sum(1 for s in suggestions if s["status"] == "pending"),
                "engine": (resume.get("parsed_json") or {}).get("engine"),
            } if resume else None,
            "interview": {
                "id": interview["id"], "score": interview_score, "status": interview["status"], "answered": answered,
                "total_questions": conn.execute("SELECT COUNT(*) AS n FROM questions WHERE interview_id = ?", (interview["id"],)).fetchone()["n"],
            } if interview else None,
            "quiz_average": quiz_avg,
            "interviews_today": interviews_today,
            "interviews_left": interviews_left,
            "daily_limit": config.DAILY_INTERVIEW_LIMIT,
            "next_step": next_step,
            "focus": [{"id": c["id"], "text": c["text"], "status": c["defense_status"], "confidence": c["confidence_score"], "section": c["section"]} for c in focus],
            "journey": journey,
            "counts": {"claims": len(claims), "strong": len(claims) - len(shaky) - len(risky), "shaky": len(shaky), "at_risk": len(risky)},
            "mastery": insights.mastery(conn, user["id"]),
            "patterns": insights.patterns(conn, user["id"]),
            "difficulty": insights.difficulty(conn, user["id"]),
            "engine": llm.engine_label(),
            "llm_configured": llm.available(),
        }
    finally:
        conn.close()
