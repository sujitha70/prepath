import base64
import hashlib
import hmac
import json
import os
import time

from svc import config

PBKDF2_ITERATIONS = 200_000


def _b64e(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def _b64d(s: str) -> bytes:
    pad = "=" * (-len(s) % 4)
    return base64.urlsafe_b64decode(s + pad)


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${_b64e(salt)}${_b64e(digest)}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, iters, salt_b64, digest_b64 = stored.split("$")
        if algo != "pbkdf2_sha256":
            return False
        digest = hashlib.pbkdf2_hmac("sha256", password.encode(), _b64d(salt_b64), int(iters))
        return hmac.compare_digest(digest, _b64d(digest_b64))
    except Exception:
        return False


def _sign(payload: bytes) -> str:
    return _b64e(hmac.new(config.SECRET_KEY.encode(), payload, hashlib.sha256).digest())


def create_token(user_id: str, role: str = "student") -> str:
    payload = json.dumps(
        {"sub": user_id, "role": role, "exp": int(time.time()) + config.SESSION_DAYS * 86400},
        separators=(",", ":"),
    ).encode()
    return f"{_b64e(payload)}.{_sign(payload)}"


def decode_token(token: str) -> dict | None:
    try:
        body, sig = token.split(".")
        payload = _b64d(body)
        if not hmac.compare_digest(_sign(payload), sig):
            return None
        data = json.loads(payload)
        if data.get("exp", 0) < time.time():
            return None
        return data
    except Exception:
        return None


def hash_otp(code: str) -> str:
    return hmac.new(config.SECRET_KEY.encode(), code.encode(), hashlib.sha256).hexdigest()
