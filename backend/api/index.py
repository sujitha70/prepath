"""Vercel Python entrypoint: exposes the FastAPI app as an ASGI handler."""
import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

from svc.main import app  # noqa: E402  (re-exported for the runtime)
