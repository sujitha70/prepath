"""Jobs and tracker routes (Phase 3, spec F13-F16).

Listings come from free public job APIs, refreshed on request with a short cache in
the database. Matching is weighted skill-and-claim overlap against the candidate's
own resume claims; the response says which skills she already claims, which are
missing, and which of her claims are too thin to defend for that role.
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends

from svc import db
from svc.deps import api_error, current_user
from svc.ml import jobmatch

router = APIRouter(tags=["jobs"])

SOURCES = ("remotive", "arbeitnow", "jobicy", "remoteok")
CACHE_MINUTES = 45
STATUSES = ("saved", "applied", "interview", "offer", "rejected")


def _latest_resume(conn, user_id: str):
    row = conn.execute("SELECT * FROM resumes WHERE user_id = ? ORDER BY version DESC LIMIT 1", (user_id,)).fetchone()
    return db.row_to_dict(row) if row else None


def _claims(conn, resume_id: str) -> list[dict]:
    return [db.row_to_dict(r) for r in conn.execute("SELECT * FROM claims WHERE resume_id = ?", (resume_id,)).fetchall()]


def _stored_jobs(conn) -> list[dict]:
    rows = conn.execute("SELECT * FROM jobs ORDER BY created_at DESC").fetchall()
    return [db.row_to_dict(r) for r in rows]


def _refresh(conn) -> tuple[list[dict], dict]:
    statuses: dict[str, dict] = {}
    # Four independent APIs, fetched together: a slow one must not eat the request budget.
    with ThreadPoolExecutor(max_workers=len(SOURCES)) as pool:
        results = dict(zip(SOURCES, pool.map(jobmatch.fetch_source, SOURCES)))

    existing_rows = conn.execute("SELECT source, external_id FROM jobs").fetchall()
    existing = {(row["source"], row["external_id"]) for row in existing_rows}
    now = db.now()
    fresh: list[tuple] = []
    for source in SOURCES:
        items, error = results.get(source, ([], "no result"))
        if error:
            statuses[source] = {"ok": False, "error": str(error), "count": 0}
            continue
        kept = [j for j in items if jobmatch.student_friendly(j)][:40]
        for job in kept:
            key = (job["source"], job["external_id"])
            if key in existing:
                continue
            existing.add(key)
            fresh.append((
                db.new_id(), job["source"], job["external_id"], job["title"], job["company"], job["location"],
                ",".join(job["skills"]), job["apply_url"], job["risk_flag"], job["scam_probability"],
                str(job["risk_tokens"]), now, now, job["remote"], job["description"], job["posted_at"], job["job_type"],
            ))
        statuses[source] = {"ok": True, "count": len(kept)}

    # One bulk insert and one stamp, so a serverless request stays inside its budget.
    if fresh:
        conn.executemany(
            "INSERT INTO jobs (id, source, external_id, title, company, location, skills, apply_url, risk_flag, scam_probability, risk_tokens_json, created_at, fetched_at, remote, description, posted_at, job_type) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            fresh,
        )
    conn.execute("UPDATE jobs SET fetched_at = ?", (now,))
    conn.commit()
    return _stored_jobs(conn), statuses


def _cache_fresh(conn) -> bool:
    row = conn.execute("SELECT MAX(fetched_at) AS latest FROM jobs").fetchone()
    latest = row["latest"] if row else None
    if not latest:
        return False
    try:
        stamp = datetime.fromisoformat(str(latest).replace("Z", "+00:00"))
    except Exception:
        return False
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=timezone.utc)
    return datetime.now(timezone.utc) - stamp < timedelta(minutes=CACHE_MINUTES)


@router.get("/jobs")
def list_jobs(refresh: int = 0, limit: int = 40, user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        resume = _latest_resume(conn, user["id"])
        claims = _claims(conn, resume["id"]) if resume else []
        parsed = (resume or {}).get("parsed_json") or {}
        target_role = parsed.get("target_role") or user.get("target_role") or ""

        statuses: dict = {}
        needs_refresh = bool(refresh) or not _cache_fresh(conn)
        if needs_refresh:
            _, statuses = _refresh(conn)
        rows = _stored_jobs(conn)
        for job in rows:
            # skills is stored as a comma-joined string; scoring needs the list.
            job["skills"] = [s for s in (job.get("skills") or "").split(",") if len(s.strip()) > 1]

        profile = jobmatch.resume_profile(claims, target_role)
        scored = [jobmatch.score_job(job, profile, target_role) for job in rows]
        # A job board is noise by default. Keep what is plausibly hers; loosen only
        # when that leaves too little to show.
        relevant = [j for j in scored if j["match"] >= 18]
        if len(relevant) < 8:
            relevant = [j for j in scored if j["match"] >= 8]
        scored = relevant or scored
        # Keep the list mixed: no single source should fill the page.
        scored.sort(key=lambda j: (j["risk_flag"], -j["match"]))
        per_source: dict[str, int] = {}
        mixed = []
        for job in scored:
            count = per_source.get(job["source"], 0)
            if count >= 10:
                continue
            per_source[job["source"]] = count + 1
            mixed.append(job)
        scored = mixed

        tracked = {r["job_id"]: db.row_to_dict(r) for r in conn.execute("SELECT * FROM applications WHERE user_id = ?", (user["id"],)).fetchall()}
        out = []
        for job in scored[: max(1, min(120, limit))]:
            out.append({
                "id": job["id"],
                "source": job["source"],
                "title": job["title"],
                "company": job["company"],
                "location": job["location"],
                "remote": bool(job.get("remote")),
                "job_type": job.get("job_type"),
                "match": job["match"],
                "matched_skills": job["matched_skills"],
                "missing_skills": job["missing_skills"],
                "shaky_skills": job["shaky_skills"],
                "why": job["why"],
                "apply_url": job["apply_url"],
                "posted_at": jobmatch._iso(job.get("posted_at")),
                "risk_flag": bool(job.get("risk_flag")),
                "risk_probability": job.get("scam_probability"),
                "risk_tokens": job.get("risk_tokens_json"),
                "tracked_status": tracked.get(job["id"], {}).get("status"),
            })

        healthy = [s for s, v in statuses.items() if v.get("ok")]
        broken = {s: v["error"] for s, v in statuses.items() if not v.get("ok")}
        return {
            "jobs": out,
            "count": len(out),
            "sources": {
                "used": list(SOURCES),
                "healthy": healthy,
                "failed": broken,
                "note": "Listings come from Remotive, Arbeitnow, Jobicy and Remote OK through their public JSON APIs. Each card links to the original posting.",
            },
            "matching": "Match is weighted skill-and-claim overlap against your own resume claims, not a trained embedding model. Missing skills are what the listing asks for that your resume never claims.",
            "has_resume": bool(resume),
            "target_role": target_role,
            "tracked": {status: sum(1 for t in tracked.values() if t.get("status") == status) for status in STATUSES},
        }
    finally:
        conn.close()


@router.get("/jobs/{job_id}")
def get_job(job_id: str, user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        row = conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
        if not row:
            raise api_error(404, "not_found", "That job is no longer in the list. Refresh to fetch the latest listings.")
        job = db.row_to_dict(row)
        resume = _latest_resume(conn, user["id"])
        claims = _claims(conn, resume["id"]) if resume else []
        parsed = (resume or {}).get("parsed_json") or {}
        target_role = parsed.get("target_role") or user.get("target_role") or ""
        job["skills"] = [s for s in (job.get("skills") or "").split(",") if s]
        scored = jobmatch.score_job(job, jobmatch.resume_profile(claims, target_role), target_role)
        scored["description"] = job.get("description") or ""
        scored["risk_tokens"] = job.get("risk_tokens_json")
        return {"job": scored}
    finally:
        conn.close()


@router.post("/jobs/{job_id}/track")
def track_job(job_id: str, payload: dict, user: dict = Depends(current_user)):
    status = str((payload or {}).get("status") or "saved").strip().lower()
    if status not in STATUSES:
        raise api_error(422, "bad_status", "Status must be saved, applied, interview, offer or rejected.")
    conn = db.connect()
    try:
        job = conn.execute("SELECT id FROM jobs WHERE id = ?", (job_id,)).fetchone()
        if not job:
            raise api_error(404, "not_found", "That job is no longer in the list.")
        existing = conn.execute("SELECT * FROM applications WHERE user_id = ? AND job_id = ?", (user["id"], job_id)).fetchone()
        if existing:
            conn.execute("UPDATE applications SET status = ? WHERE id = ?", (status, existing["id"]))
        else:
            conn.execute(
                "INSERT INTO applications (id, user_id, job_id, status, notes, created_at) VALUES (?,?,?,?,?,?)",
                (db.new_id(), user["id"], job_id, status, None, db.now()),
            )
        conn.commit()
        return {"ok": True, "job_id": job_id, "status": status}
    finally:
        conn.close()


@router.get("/tracker")
def tracker(user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        rows = conn.execute(
            """SELECT a.id, a.status, a.created_at, j.id AS job_id, j.title, j.company, j.apply_url, j.source, j.location
               FROM applications a JOIN jobs j ON j.id = a.job_id WHERE a.user_id = ? ORDER BY a.created_at DESC""",
            (user["id"],),
        ).fetchall()
        items = [db.row_to_dict(r) for r in rows]
        grouped = {status: [i for i in items if i["status"] == status] for status in STATUSES}
        return {"items": items, "grouped": grouped, "total": len(items)}
    finally:
        conn.close()


@router.post("/jobs/{job_id}/report")
def report_job(job_id: str, payload: dict, user: dict = Depends(current_user)):
    reason = str((payload or {}).get("reason") or "").strip()[:500]
    conn = db.connect()
    try:
        if not conn.execute("SELECT id FROM jobs WHERE id = ?", (job_id,)).fetchone():
            raise api_error(404, "not_found", "That job is no longer in the list.")
        conn.execute(
            "INSERT INTO job_reports (id, user_id, job_id, reason, status, created_at) VALUES (?,?,?,?,?,?)",
            (db.new_id(), user["id"], job_id, reason, "open", db.now()),
        )
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()
