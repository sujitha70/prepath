import json
import pathlib

from fastapi import APIRouter, Depends, File, Form, Response, UploadFile

from svc import config, db
from svc.deps import api_error, current_user
from svc.ml import export, fallback, llm, parsing
from svc.schemas import SuggestionPatch

router = APIRouter(tags=["resumes"])

ALLOWED_EXT = (".pdf", ".docx")


def _load_resume(conn, resume_id: str, user_id: str) -> dict:
    row = conn.execute("SELECT * FROM resumes WHERE id = ? AND user_id = ?", (resume_id, user_id)).fetchone()
    if not row:
        raise api_error(404, "not_found", "Resume not found.")
    return db.row_to_dict(row)


def resume_payload(conn, resume: dict) -> dict:
    claims = [db.row_to_dict(r) for r in conn.execute("SELECT * FROM claims WHERE resume_id = ? ORDER BY created_at, id", (resume["id"],)).fetchall()]
    suggestions = [db.row_to_dict(r) for r in conn.execute("SELECT * FROM suggestions WHERE resume_id = ? ORDER BY created_at, id", (resume["id"],)).fetchall()]
    parsed = resume.get("parsed_json") or {}
    return {
        "resume": {
            "id": resume["id"],
            "file_name": resume.get("file_name"),
            "score": resume.get("score"),
            "subscores": resume.get("subscores_json") or {},
            "summary": parsed.get("summary"),
            "strengths": parsed.get("strengths", []),
            "risks": parsed.get("risks", []),
            "version": resume.get("version", 1),
            "created_at": resume.get("created_at"),
            "engine": parsed.get("engine"),
            "degraded": parsed.get("degraded", False),
            "pii": parsed.get("pii", {}),
            "target_role": parsed.get("target_role"),
        },
        "sections": parsed.get("sections", []),
        "claims": claims,
        "suggestions": suggestions,
    }


@router.post("/resumes")
async def upload_resume(
    file: UploadFile = File(...),
    target_role: str = Form(""),
    consent: str = Form("false"),
    user: dict = Depends(current_user),
):
    if str(consent).lower() not in ("true", "1", "on", "yes"):
        raise api_error(422, "consent_required", "Tick the consent box before uploading your resume.")
    name = file.filename or "resume.pdf"
    if not name.lower().endswith(ALLOWED_EXT):
        raise api_error(422, "unsupported_type", "Upload a PDF or DOCX file.")
    data = await file.read()
    if len(data) > config.MAX_UPLOAD_BYTES:
        raise api_error(413, "file_too_large", "Resume must be 5 MB or smaller.")
    if not data:
        raise api_error(422, "empty_file", "That file is empty.")
    try:
        raw_text = parsing.extract_text(data, name)
    except Exception as exc:
        raise api_error(422, "parse_failed", f"Could not read that file: {exc}")
    if len(raw_text) < 120:
        raise api_error(422, "scanned_pdf", "That PDF looks scanned or has almost no text. Export a text-based PDF and try again.")

    redacted, pii_counts = parsing.redact_pii(raw_text)
    sections = parsing.parse_sections(redacted)
    if not sections:
        raise api_error(422, "parse_failed", "No resume sections found in that file.")

    role = (target_role or "").strip() or (user.get("target_role") or "")
    local_claims = fallback.extract_claims(sections)
    analysis, engine, degraded = llm.analyze_resume(sections, local_claims, role)
    sug_list, sug_engine, _ = llm.make_suggestions(sections)

    resume_id = db.new_id()
    stored_path = config.UPLOAD_DIR / f"{resume_id}{pathlib.Path(name).suffix.lower()}"
    stored_path.write_bytes(data)

    conn = db.connect()
    try:
        prev = conn.execute("SELECT id, version FROM resumes WHERE user_id = ? ORDER BY version DESC LIMIT 1", (user["id"],)).fetchone()
        version = (prev["version"] + 1) if prev else 1
        parsed = {
            "sections": sections,
            "summary": analysis.get("summary"),
            "strengths": analysis.get("strengths", []),
            "risks": analysis.get("risks", []),
            "engine": engine,
            "degraded": degraded,
            "pii": pii_counts,
            "target_role": role,
            "suggestion_engine": sug_engine,
        }
        conn.execute(
            "INSERT INTO resumes (id, user_id, file_path, file_name, raw_text, redacted_text, parsed_json, score, subscores_json, version, parent_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            (resume_id, user["id"], str(stored_path), name, raw_text, redacted, json.dumps(parsed), analysis.get("score"), json.dumps(analysis.get("subscores", {})), version, prev["id"] if prev else None, db.now()),
        )
        for claim in analysis.get("claims", []):
            conn.execute(
                "INSERT INTO claims (id, resume_id, text, entity_type, section, defense_status, confidence_score, created_at) VALUES (?,?,?,?,?,?,?,?)",
                (db.new_id(), resume_id, claim["text"], claim.get("entity_type"), claim.get("section"), claim.get("defense_status"), claim.get("confidence"), db.now()),
            )
        for sug in sug_list:
            conn.execute(
                "INSERT INTO suggestions (id, resume_id, section, original, suggested, reason, kind, status, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
                (db.new_id(), resume_id, sug.get("section"), sug["original"], sug["suggested"], sug.get("reason"), sug.get("kind", "rewrite"), "pending", db.now()),
            )
        if role and role != user.get("target_role"):
            conn.execute("UPDATE users SET target_role = ? WHERE id = ?", (role, user["id"]))
        conn.commit()
        resume = _load_resume(conn, resume_id, user["id"])
        payload = resume_payload(conn, resume)
    finally:
        conn.close()
    return payload


@router.get("/resumes")
def list_resumes(user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        rows = conn.execute("SELECT id, file_name, score, version, created_at FROM resumes WHERE user_id = ? ORDER BY version DESC", (user["id"],)).fetchall()
    finally:
        conn.close()
    return {"resumes": [dict(r) for r in rows]}


@router.get("/resumes/{resume_id}")
def get_resume(resume_id: str, user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        resume = _load_resume(conn, resume_id, user["id"])
        return resume_payload(conn, resume)
    finally:
        conn.close()


@router.delete("/resumes/{resume_id}")
def delete_resume(resume_id: str, user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        resume = _load_resume(conn, resume_id, user["id"])
        conn.execute("DELETE FROM suggestions WHERE resume_id = ?", (resume_id,))
        conn.execute("DELETE FROM claims WHERE resume_id = ?", (resume_id,))
        conn.execute("DELETE FROM resumes WHERE id = ?", (resume_id,))
        conn.commit()
        if resume.get("file_path"):
            try:
                pathlib.Path(resume["file_path"]).unlink(missing_ok=True)
            except Exception:
                pass
    finally:
        conn.close()
    return {"ok": True}


@router.patch("/suggestions/{suggestion_id}")
def patch_suggestion(suggestion_id: str, payload: SuggestionPatch, user: dict = Depends(current_user)):
    if payload.status not in ("accepted", "kept", "pending"):
        raise api_error(422, "invalid_status", "Status must be accepted, kept or pending.")
    conn = db.connect()
    try:
        row = conn.execute(
            "SELECT s.* FROM suggestions s JOIN resumes r ON r.id = s.resume_id WHERE s.id = ? AND r.user_id = ?",
            (suggestion_id, user["id"]),
        ).fetchone()
        if not row:
            raise api_error(404, "not_found", "Suggestion not found.")
        conn.execute("UPDATE suggestions SET status = ? WHERE id = ?", (payload.status, suggestion_id))
        conn.commit()
        out = db.row_to_dict(conn.execute("SELECT * FROM suggestions WHERE id = ?", (suggestion_id,)).fetchone())
    finally:
        conn.close()
    return {"suggestion": out}


@router.get("/resumes/{resume_id}/export")
def export_resume(resume_id: str, user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        resume = _load_resume(conn, resume_id, user["id"])
        rows = conn.execute("SELECT * FROM suggestions WHERE resume_id = ? AND status = 'accepted'", (resume_id,)).fetchall()
    finally:
        conn.close()
    accepted = {r["original"]: r["suggested"] for r in rows}
    parsed = resume.get("parsed_json") or {}
    pdf = export.build_resume_pdf(parsed.get("sections", []), accepted, title=f"Resume v{resume.get('version', 1)}")
    filename = (resume.get("file_name") or "resume").rsplit(".", 1)[0] + "-updated.pdf"
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
