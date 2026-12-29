from fastapi import HTTPException, Request

from svc import config, db
from svc.security import decode_token


def api_error(status: int, code: str, message: str, details=None) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message, "details": details})


def current_user(request: Request) -> dict:
    token = request.cookies.get(config.COOKIE_NAME)
    if not token:
        header = request.headers.get("authorization", "")
        if header.lower().startswith("bearer "):
            token = header[7:].strip()
    if not token:
        raise api_error(401, "unauthorized", "Sign in to continue.")
    data = decode_token(token)
    if not data:
        raise api_error(401, "unauthorized", "Your session expired. Sign in again.")
    conn = db.connect()
    try:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (data["sub"],)).fetchone()
    finally:
        conn.close()
    if not row:
        raise api_error(401, "unauthorized", "Account not found.")
    return db.row_to_dict(row)


def admin_user(request: Request) -> dict:
    user = current_user(request)
    if user.get("role") != "admin":
        raise api_error(403, "forbidden", "Admin access only.")
    return user
