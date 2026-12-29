import re
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Request, Response

from svc import config, db, emailer
from svc.deps import api_error, current_user
from svc.schemas import ForgotRequest, LoginRequest, ProfileUpdate, ResetRequest, SignupRequest
from svc.security import create_token, hash_otp, hash_password, verify_password

router = APIRouter(prefix="/auth", tags=["auth"])
me_router = APIRouter(tags=["auth"])

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$")
OTP_TTL_MINUTES = 10
OTP_MAX_ATTEMPTS = 5
OTP_RATE_LIMIT = 3
OTP_RATE_WINDOW_MINUTES = 15


def _set_session(response: Response, request: Request, user: dict) -> None:
    token = create_token(user["id"], user.get("role", "student"))
    response.set_cookie(
        config.COOKIE_NAME,
        token,
        max_age=config.SESSION_DAYS * 86400,
        httponly=True,
        samesite="lax",
        secure=request.url.scheme == "https",
        path="/",
    )


def public_user(user: dict) -> dict:
    return {
        "id": user["id"],
        "email": user["email"],
        "name": user.get("name"),
        "role": user.get("role", "student"),
        "target_role": user.get("target_role"),
        "grad_year": user.get("grad_year"),
    }


@router.post("/signup")
def signup(payload: SignupRequest, request: Request, response: Response):
    email = payload.email.strip().lower()
    if not EMAIL_RE.match(email):
        raise api_error(422, "invalid_email", "Enter a valid email address.")
    conn = db.connect()
    try:
        exists = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if exists:
            raise api_error(409, "email_taken", "An account with this email already exists.")
        user_id = db.new_id()
        role = "admin" if email in config.ADMIN_EMAILS else "student"
        conn.execute(
            "INSERT INTO users (id, email, name, password_hash, role, target_role, grad_year, created_at) VALUES (?,?,?,?,?,?,?,?)",
            (user_id, email, (payload.name or "").strip() or None, hash_password(payload.password), role, payload.target_role, None, db.now()),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    finally:
        conn.close()
    user = db.row_to_dict(row)
    _set_session(response, request, user)
    return {"user": public_user(user)}


@router.post("/login")
def login(payload: LoginRequest, request: Request, response: Response):
    email = payload.email.strip().lower()
    conn = db.connect()
    try:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
    finally:
        conn.close()
    if not row or not verify_password(payload.password, row["password_hash"]):
        raise api_error(401, "invalid_credentials", "Email or password is incorrect.")
    user = db.row_to_dict(row)
    _set_session(response, request, user)
    return {"user": public_user(user)}


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(config.COOKIE_NAME, path="/")
    return {"ok": True}


@router.post("/forgot")
def forgot(payload: ForgotRequest):
    email = payload.email.strip().lower()
    conn = db.connect()
    try:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        generic = {"ok": True, "message": "If that email has an account, a reset code is on its way."}
        if not row:
            return generic
        window_start = (datetime.now(timezone.utc) - timedelta(minutes=OTP_RATE_WINDOW_MINUTES)).isoformat()
        recent = conn.execute(
            "SELECT COUNT(*) AS n FROM password_resets WHERE user_id = ? AND created_at >= ?",
            (row["id"], window_start),
        ).fetchone()["n"]
        if recent >= OTP_RATE_LIMIT:
            raise api_error(429, "rate_limited", "Too many reset codes requested. Try again in 15 minutes.")
        code = f"{int.from_bytes(__import__('os').urandom(4), 'big') % 1000000:06d}"
        expires = (datetime.now(timezone.utc) + timedelta(minutes=OTP_TTL_MINUTES)).isoformat()
        conn.execute(
            "INSERT INTO password_resets (id, user_id, code_hash, expires_at, attempts, used, created_at) VALUES (?,?,?,?,0,0,?)",
            (db.new_id(), row["id"], hash_otp(code), expires, db.now()),
        )
        conn.commit()
    finally:
        conn.close()

    sent, detail = emailer.send_email(
        email,
        "Your PrepPath reset code",
        f"Your PrepPath password reset code is {code}. It expires in {OTP_TTL_MINUTES} minutes.\n\n"
        "If you did not request this, you can ignore this email.",
    )
    resp = dict(generic)
    resp["delivery"] = "email" if sent else "unavailable"
    if not sent and config.DEV_MODE:
        resp["dev_code"] = code
        resp["dev_note"] = "Dev mode: no email provider configured, so the code is returned here."
    return resp


@router.post("/reset")
def reset(payload: ResetRequest):
    email = payload.email.strip().lower()
    conn = db.connect()
    try:
        user = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if not user:
            raise api_error(400, "invalid_code", "That code is not valid.")
        rows = conn.execute(
            "SELECT * FROM password_resets WHERE user_id = ? AND used = 0 ORDER BY created_at DESC LIMIT 1",
            (user["id"],),
        ).fetchone()
        if not rows:
            raise api_error(400, "invalid_code", "Request a new code.")
        record = dict(rows)
        if record["attempts"] >= OTP_MAX_ATTEMPTS:
            raise api_error(400, "too_many_attempts", "Too many attempts. Request a new code.")
        expires = datetime.fromisoformat(record["expires_at"])
        if datetime.now(timezone.utc) > expires:
            raise api_error(400, "expired_code", "That code expired. Request a new one.")
        if hash_otp(payload.code.strip()) != record["code_hash"]:
            conn.execute("UPDATE password_resets SET attempts = attempts + 1 WHERE id = ?", (record["id"],))
            conn.commit()
            raise api_error(400, "invalid_code", "That code is not valid.")
        conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", (hash_password(payload.new_password), user["id"]))
        conn.execute("UPDATE password_resets SET used = 1 WHERE id = ?", (record["id"],))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True, "message": "Password updated. Sign in with your new password."}


@me_router.get("/me")
def get_me(user: dict = Depends(current_user)):
    return {"user": public_user(user)}


@me_router.patch("/me")
def patch_me(payload: ProfileUpdate, user: dict = Depends(current_user)):
    fields, values = [], []
    for key in ("name", "target_role", "grad_year"):
        value = getattr(payload, key)
        if value is not None:
            fields.append(f"{key} = ?")
            values.append(value)
    if fields:
        values.append(user["id"])
        conn = db.connect()
        try:
            conn.execute(f"UPDATE users SET {', '.join(fields)} WHERE id = ?", values)
            conn.commit()
        finally:
            conn.close()
    conn = db.connect()
    try:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
    finally:
        conn.close()
    return {"user": public_user(db.row_to_dict(row))}


@me_router.delete("/me")
def delete_me(response: Response, user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        resumes = conn.execute("SELECT id FROM resumes WHERE user_id = ?", (user["id"],)).fetchall()
        for r in resumes:
            conn.execute("DELETE FROM suggestions WHERE resume_id = ?", (r["id"],))
            conn.execute("DELETE FROM claims WHERE resume_id = ?", (r["id"],))
        interviews = conn.execute("SELECT id FROM interviews WHERE user_id = ?", (user["id"],)).fetchall()
        for i in interviews:
            conn.execute("DELETE FROM questions WHERE interview_id = ?", (i["id"],))
            conn.execute("DELETE FROM answers WHERE interview_id = ?", (i["id"],))
        conn.execute("DELETE FROM interviews WHERE user_id = ?", (user["id"],))
        conn.execute("DELETE FROM resumes WHERE user_id = ?", (user["id"],))
        conn.execute("DELETE FROM password_resets WHERE user_id = ?", (user["id"],))
        conn.execute("DELETE FROM applications WHERE user_id = ?", (user["id"],))
        conn.execute("DELETE FROM users WHERE id = ?", (user["id"],))
        conn.commit()
    finally:
        conn.close()
    response.delete_cookie(config.COOKIE_NAME, path="/")
    return {"ok": True}
