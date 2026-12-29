"""Learning loop: everything derived from the user's own answer history.

Nothing here is a model. It is deterministic aggregation over rows PrepPath already
stores (answers -> questions -> interviews), which is what makes the "learns from your
data" claim checkable: the numbers move only when new answers are scored.
"""
import json

from svc import db

AXES = ("correctness", "depth", "clarity", "relevance")


def update_topic_stats(conn, user_id: str, topic: str | None, score: float) -> None:
    label = (topic or "General").strip()[:80] or "General"
    row = conn.execute("SELECT * FROM topic_stats WHERE user_id = ? AND topic = ?", (user_id, label)).fetchone()
    if row:
        conn.execute(
            "UPDATE topic_stats SET attempts = ?, total_score = ?, prev_score = ?, last_score = ?, updated_at = ? WHERE id = ?",
            (row["attempts"] + 1, row["total_score"] + score, row["last_score"], score, db.now(), row["id"]),
        )
    else:
        conn.execute(
            "INSERT INTO topic_stats (id, user_id, topic, attempts, total_score, last_score, prev_score, updated_at, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
            (db.new_id(), user_id, label, 1, score, score, None, db.now(), db.now()),
        )


def mastery(conn, user_id: str, limit: int = 6) -> list[dict]:
    rows = conn.execute(
        "SELECT * FROM topic_stats WHERE user_id = ? ORDER BY attempts DESC, (total_score * 1.0 / attempts) ASC LIMIT ?",
        (user_id, limit),
    ).fetchall()
    out = []
    for r in rows:
        avg = r["total_score"] / max(1, r["attempts"])
        prev = r["prev_score"]
        out.append({
            "topic": r["topic"],
            "attempts": r["attempts"],
            "average": round(avg, 1),
            "last": round(r["last_score"], 1) if r["last_score"] is not None else None,
            "trend": round(r["last_score"] - prev, 1) if prev is not None and r["last_score"] is not None else None,
            "level": "weak" if avg < 55 else ("shaky" if avg < 75 else "solid"),
        })
    return out


def _answer_rows(conn, user_id: str):
    return conn.execute(
        """SELECT a.score, a.confidence_score, a.rubric_scores_json, a.defense_status, q.topic, q.kind, a.created_at
           FROM answers a
           JOIN questions q ON q.id = a.question_id
           JOIN interviews i ON i.id = a.interview_id
           WHERE i.user_id = ? ORDER BY a.created_at""",
        (user_id,),
    ).fetchall()


def difficulty(conn, user_id: str) -> dict:
    rows = _answer_rows(conn, user_id)
    if not rows:
        return {"level": "foundation", "followup_cap": 2, "label": "Foundation — more follow-ups, slower pace"}
    recent = [r["score"] for r in rows[-3:]]
    avg = sum(recent) / len(recent)
    if avg >= 75:
        return {"level": "pressure", "followup_cap": 1, "label": "Pressure — you are scoring well, fewer hints"}
    if avg >= 50:
        return {"level": "steady", "followup_cap": 2, "label": "Steady — one follow-up per weak answer"}
    return {"level": "foundation", "followup_cap": 3, "label": "Foundation — follow-ups until the claim is covered"}


def prioritise_claims(conn, user_id: str, claims: list[dict]) -> list[dict]:
    """Weakest claims first, and claims overlapping a weak topic before the rest."""
    weak_topics = [m["topic"].lower() for m in mastery(conn, user_id, limit=5) if m["level"] in ("weak", "shaky")]
    rank = {"At Risk": 0, "Shaky": 1, "Strong": 2}

    def key(claim: dict):
        text = (claim.get("text") or "").lower()
        topic_hit = any(word and word in text for word in weak_topics)
        return (0 if topic_hit else 1, rank.get(claim.get("defense_status") or "Shaky", 1))

    return sorted(claims, key=key)


def patterns(conn, user_id: str) -> list[dict]:
    rows = _answer_rows(conn, user_id)
    if not rows:
        return []
    out: list[dict] = []

    for m in mastery(conn, user_id, limit=8):
        if m["attempts"] >= 2 and m["average"] < 65:
            out.append({
                "kind": "repeat_weak",
                "title": f"{m['topic']} keeps coming back weak",
                "detail": f"{m['attempts']} answers, average {m['average']}/100. The next session leads with this topic.",
            })
        if m["trend"] is not None and m["trend"] >= 8:
            out.append({
                "kind": "improving",
                "title": f"{m['topic']} is improving",
                "detail": f"Up {m['trend']} points since the previous attempt on this topic.",
            })

    axis_totals = {a: 0.0 for a in AXES}
    axis_counts = {a: 0 for a in AXES}
    for r in rows:
        rubric = r["rubric_scores_json"] or {}
        if isinstance(rubric, str):
            try:
                rubric = json.loads(rubric)
            except Exception:
                rubric = {}
        for a in AXES:
            if a in rubric:
                axis_totals[a] += float(rubric[a])
                axis_counts[a] += 1
    if any(axis_counts.values()):
        weakest = min((a for a in AXES if axis_counts[a]), key=lambda a: axis_totals[a] / axis_counts[a])
        avg_axis = axis_totals[weakest] / axis_counts[weakest]
        if avg_axis < 3.4:
            out.append({
                "kind": "weak_axis",
                "title": f"{weakest.capitalize()} is your weakest axis",
                "detail": f"Averaging {avg_axis:.1f}/5 across {axis_counts[weakest]} answers.",
            })

    scores = [r["score"] for r in rows]
    confs = [(r["confidence_score"] or 0) * 100 for r in rows]
    avg_score = sum(scores) / len(scores)
    avg_conf = sum(confs) / len(confs)
    if len(rows) >= 2 and avg_conf - avg_score > 12:
        out.append({
            "kind": "calibration",
            "title": "Confidence runs ahead of the score",
            "detail": f"You rate your answers {avg_conf - avg_score:.0f} points higher than they score ({avg_conf:.0f}% vs {avg_score:.0f}).",
        })
    return out[:5]


def calibration(conn, user_id: str | None = None) -> dict:
    if user_id:
        rows = _answer_rows(conn, user_id)
    else:
        rows = conn.execute(
            """SELECT a.score, a.confidence_score, a.rubric_scores_json, a.defense_status, q.topic, q.kind, a.created_at
               FROM answers a JOIN questions q ON q.id = a.question_id ORDER BY a.created_at"""
        ).fetchall()
    if not rows:
        return {"answers": 0, "avg_score": None, "avg_confidence": None, "gap": None, "buckets": []}
    scores = [r["score"] for r in rows]
    confs = [(r["confidence_score"] or 0) * 100 for r in rows]
    buckets = []
    for low, high, label in ((0, 60, "conf < 60%"), (60, 80, "60-80%"), (80, 101, "80%+")):
        picked = [r["score"] for r in rows if low <= (r["confidence_score"] or 0) * 100 < high]
        buckets.append({
            "band": label,
            "answers": len(picked),
            "avg_score": round(sum(picked) / len(picked), 1) if picked else None,
        })
    avg_score = sum(scores) / len(scores)
    avg_conf = sum(confs) / len(confs)
    return {
        "answers": len(rows),
        "avg_score": round(avg_score, 1),
        "avg_confidence": round(avg_conf, 1),
        "gap": round(avg_conf - avg_score, 1),
        "buckets": buckets,
    }
