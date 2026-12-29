import logging
import os

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from svc import config, db, emailer
from svc.ml import llm
from svc.routers import admin, auth, dashboard, interviews, jobs, practice, repos, resumes

logging.basicConfig(level=logging.INFO)

app = FastAPI(title="PrepPath API", version="1.0.0", docs_url="/api/v1/docs", openapi_url="/api/v1/openapi.json")

origins = [o.strip() for o in os.environ.get("PREPATH_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def restore_rewritten_path(request: Request, call_next):
    """Vercel's catch-all rewrite collapses every path onto /api/index, so the
    client sends the real API path in x-pp-path and we restore it before routing."""
    if request.scope.get("path", "").rstrip("/") == "/api/index":
        original = request.headers.get("x-pp-path") or request.query_params.get("orig")
        if original:
            restored = "/" + original.lstrip("/")
            request.scope["path"] = restored
            request.scope["raw_path"] = restored.encode()
    return await call_next(request)


@app.exception_handler(HTTPException)
async def http_error_handler(request: Request, exc: HTTPException):
    detail = exc.detail
    if isinstance(detail, dict) and "code" in detail:
        body = {"code": detail.get("code"), "message": detail.get("message"), "details": detail.get("details")}
    else:
        body = {"code": "error", "message": str(detail), "details": None}
    return JSONResponse(status_code=exc.status_code, content=body)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError):
    return JSONResponse(
        status_code=422,
        content={"code": "validation_error", "message": "Check the submitted fields.", "details": exc.errors()},
    )


@app.on_event("startup")
def startup():
    db.init_db()


@app.get("/api/v1/health")
def health():
    return {
        "status": "ok",
        "engine": llm.engine_label(),
        "llm_configured": llm.available(),
        "email": emailer.delivery_mode(),
        "dev_mode": config.DEV_MODE,
    }


app.include_router(auth.router, prefix="/api/v1")
app.include_router(auth.me_router, prefix="/api/v1")
app.include_router(resumes.router, prefix="/api/v1")
app.include_router(interviews.router, prefix="/api/v1")
app.include_router(dashboard.router, prefix="/api/v1")
app.include_router(practice.router, prefix="/api/v1")
app.include_router(jobs.router, prefix="/api/v1")
app.include_router(repos.router, prefix="/api/v1")
app.include_router(admin.router, prefix="/api/v1")
