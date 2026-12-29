import os
import pathlib
import secrets
import tempfile

BASE_DIR = pathlib.Path(__file__).resolve().parent.parent
# Serverless hosts (Vercel) mount the code read-only; only /tmp is writable there.
_DEFAULT_DATA = pathlib.Path(tempfile.gettempdir()) / "prepath-data" if os.environ.get("VERCEL") else BASE_DIR / "data"
DATA_DIR = pathlib.Path(os.environ.get("PREPATH_DATA_DIR", str(_DEFAULT_DATA)))
DATA_DIR.mkdir(parents=True, exist_ok=True)
UPLOAD_DIR = DATA_DIR / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


def _load_or_make_secret() -> str:
    p = DATA_DIR / "secret.key"
    if p.exists():
        return p.read_text().strip()
    s = secrets.token_urlsafe(48)
    p.write_text(s)
    return s


SECRET_KEY = os.environ.get("PREPATH_SECRET_KEY") or _load_or_make_secret()
DB_PATH = os.environ.get("PREPATH_DB", str(DATA_DIR / "prepath.db"))

# LLM provider. Gemini first (free tier); a deterministic offline engine is the fallback.
GEMINI_API_KEY = (
    os.environ.get("GEMINI_API_KEY")
    or os.environ.get("GOOGLE_API_KEY")
    or os.environ.get("PREPATH_GEMINI_API_KEY")
    or ""
)
GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.5-flash-lite")
GEMINI_MODEL_FALLBACKS = [m.strip() for m in os.environ.get("GEMINI_MODEL_FALLBACKS", "gemini-3.8-flash").split(",") if m.strip()]
DATABASE_URL = os.environ.get("DATABASE_URL", "")
DB_SCHEMA = os.environ.get("PREPATH_DB_SCHEMA", "prepath")
LLM_TIMEOUT_SECONDS = float(os.environ.get("PREPATH_LLM_TIMEOUT", "22"))

# Email (OTP delivery). SMTP or Resend; without either the app runs in dev mode.
SMTP_HOST = os.environ.get("SMTP_HOST", "")
SMTP_PORT = int(os.environ.get("SMTP_PORT", "587"))
SMTP_USER = os.environ.get("SMTP_USER", "")
SMTP_PASS = os.environ.get("SMTP_PASS", "")
SMTP_FROM = os.environ.get("SMTP_FROM", SMTP_USER)
RESEND_API_KEY = os.environ.get("RESEND_API_KEY", "")
RESEND_FROM = os.environ.get("RESEND_FROM", "PrepPath <onboarding@resend.dev>")

DEV_MODE = os.environ.get("PREPATH_DEV", "1") == "1"
ADMIN_EMAILS = {e.strip().lower() for e in os.environ.get("PREPATH_ADMIN_EMAILS", "").split(",") if e.strip()}

COOKIE_NAME = "pp_session"
SESSION_DAYS = 7
MAX_UPLOAD_BYTES = 5 * 1024 * 1024
DAILY_INTERVIEW_LIMIT = int(os.environ.get("PREPATH_DAILY_INTERVIEW_LIMIT", "3"))
QUESTIONS_PER_SESSION = 8
MAX_FOLLOWUPS = 3
