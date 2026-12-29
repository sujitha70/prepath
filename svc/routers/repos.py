"""GitHub project questions (spec F17).

Reads a public repository with GitHub's unauthenticated REST API, keeps a small,
deterministic slice of it (metadata plus a handful of real source files), profiles
that slice with the same LLM router, and stores it so an interview can ask
questions grounded in the candidate's own code.

No tokens, no cloning, no private repositories: only what GitHub serves publicly.
When GitHub rate-limits the shared serverless egress the endpoint says so plainly
instead of inventing a repository.
"""
import json
import re
import time
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import APIRouter, Depends

from svc import db
from svc.deps import api_error, current_user
from svc.ml import fallback, llm
from svc.schemas import RepoCreate

router = APIRouter(tags=["repos"])

API = "https://api.github.com"
RAW = "https://raw.githubusercontent.com"
HEADERS = {"Accept": "application/vnd.github+json", "User-Agent": "PrepPath/1.0"}
CACHE_HOURS = 12
MAX_FILES = 6
MAX_FILE_BYTES = 9000

CODE_EXT = (
    ".py", ".ts", ".tsx", ".js", ".jsx", ".java", ".kt", ".go", ".rs", ".rb", ".cs",
    ".cpp", ".c", ".h", ".sql", ".php", ".swift", ".scala", ".sh", ".ipynb",
)
DOC_EXT = (".md", ".mdx", ".txt", ".toml", ".yaml", ".yml", ".json")
SKIP_PARTS = (
    "node_modules", "dist", "build", ".next", "vendor", ".venv", "venv", "__pycache__",
    "package-lock.json", "yarn.lock", "poetry.lock", ".min.", "migrations/", "test/", "tests/",
)


def _parse(full_name_or_url: str) -> str:
    raw = (full_name_or_url or "").strip()
    if not raw:
        raise api_error(422, "invalid_repo", "Paste a repository URL like https://github.com/user/repo.")
    raw = raw.rstrip("/")
    raw = re.sub(r"^git@github\.com:", "", raw)
    raw = re.sub(r"^(https?://)?(www\.)?github\.com/", "", raw, flags=re.IGNORECASE)
    raw = re.sub(r"\.git$", "", raw)
    parts = [p for p in raw.split("/") if p]
    if len(parts) < 2:
        raise api_error(422, "invalid_repo", "That does not look like a GitHub repository. Use https://github.com/user/repo.")
    owner, name = parts[0], parts[1]
    if not re.fullmatch(r"[A-Za-z0-9._-]+", owner) or not re.fullmatch(r"[A-Za-z0-9._-]+", name):
        raise api_error(422, "invalid_repo", "That repository name has characters GitHub does not allow.")
    return f"{owner}/{name}"


def _get(client: httpx.Client, url: str, accept: str | None = None):
    headers = dict(HEADERS)
    if accept:
        headers["Accept"] = accept
    res = client.get(url, headers=headers)
    if res.status_code == 404:
        raise api_error(404, "repo_not_found", "GitHub could not find that repository. Check it is public and the URL is right.")
    if res.status_code in (403, 429):
        remaining = res.headers.get("x-ratelimit-remaining")
        if remaining == "0":
            raise api_error(429, "github_rate_limited", "GitHub's public rate limit is used up for now. Try indexing the repo again in a few minutes.")
        raise api_error(403, "github_blocked", "GitHub refused that request. If the repository is private, PrepPath cannot read it.")
    if res.status_code >= 400:
        raise api_error(502, "github_error", f"GitHub answered {res.status_code}. Try again shortly.")
    return res


def _pick_files(tree: list[dict]) -> list[dict]:
    candidates = []
    for node in tree:
        if node.get("type") != "blob":
            continue
        path = node.get("path") or ""
        size = node.get("size") or 0
        lower = path.lower()
        base = lower.rsplit("/", 1)[-1]
        if any(skip in lower for skip in SKIP_PARTS):
            continue
        # Root-level test scripts say little about the design; real source does.
        if base.startswith("test_") or base.endswith("_test.py") or base in ("conftest.py", "setup.py"):
            continue
        if size < 120 or size > 120_000:
            continue
        is_code = lower.endswith(CODE_EXT)
        is_doc = lower.endswith(DOC_EXT)
        if not (is_code or is_doc):
            continue
        candidates.append({"path": path, "size": size, "code": is_code})
    # README first (it states intent), then the meatiest real source files.
    candidates.sort(key=lambda c: (0 if c["code"] else 1, -c["size"]))
    readme = [c for c in candidates if c["path"].lower().startswith("readme")]
    picked = readme[:1]
    for c in candidates:
        if len(picked) >= MAX_FILES:
            break
        if c["path"] in {p["path"] for p in picked}:
            continue
        picked.append(c)
    return picked


def fetch_repo(full_name: str) -> dict:
    """Metadata + a small real slice of the repository. Raises api_error on failure."""
    with httpx.Client(timeout=18.0, follow_redirects=True) as client:
        meta = _get(client, f"{API}/repos/{full_name}").json()
        if meta.get("private"):
            raise api_error(422, "repo_private", "That repository is private, so PrepPath cannot read it.")
        branch = meta.get("default_branch") or "main"
        tree_res = _get(client, f"{API}/repos/{full_name}/git/trees/{branch}?recursive=1").json()
        tree = tree_res.get("tree") or []
        picked = _pick_files(tree)
        files = []
        for item in picked:
            try:
                raw = client.get(f"{RAW}/{full_name}/{branch}/{item['path']}", timeout=12.0)
                if raw.status_code != 200:
                    continue
                text = raw.text[:MAX_FILE_BYTES]
            except httpx.HTTPError:
                continue
            files.append({"path": item["path"], "code": item["code"], "text": text})
        if not files:
            raise api_error(422, "repo_empty", "That repository has no readable source files yet.")
        return {
            "full_name": meta.get("full_name") or full_name,
            "url": meta.get("html_url") or f"https://github.com/{full_name}",
            "description": (meta.get("description") or "")[:400],
            "language": meta.get("language"),
            "stars": meta.get("stargazers_count") or 0,
            "topics": (meta.get("topics") or [])[:8],
            "branch": branch,
            "pushed_at": meta.get("pushed_at"),
            "file_count": len(tree),
            "files": files,
        }


def _public(row: dict) -> dict:
    files = row.get("files_json") or []
    return {
        "id": row["id"],
        "full_name": row.get("full_name"),
        "url": row.get("url"),
        "description": row.get("description"),
        "language": row.get("language"),
        "stars": row.get("stars") or 0,
        "branch": row.get("branch"),
        "file_count": row.get("file_count") or 0,
        "files": [{"path": f.get("path"), "code": f.get("code")} for f in files],
        "profile": row.get("profile_json") or {},
        "engine": row.get("engine"),
        "degraded": bool(row.get("degraded")),
        "fetched_at": row.get("fetched_at"),
    }


def _fresh(row: dict, pushed_at: str | None) -> bool:
    if not row or not row.get("fetched_at"):
        return False
    if pushed_at and row.get("pushed_at") and pushed_at != row.get("pushed_at"):
        return False
    try:
        fetched = datetime.fromisoformat(str(row["fetched_at"]).replace("Z", "+00:00"))
    except ValueError:
        return False
    return datetime.now(timezone.utc) - fetched < timedelta(hours=CACHE_HOURS)


@router.post("/repos")
def index_repo(payload: RepoCreate, user: dict = Depends(current_user)):
    full_name = _parse(payload.url)
    conn = db.connect()
    try:
        existing = db.row_to_dict(
            conn.execute("SELECT * FROM github_repos WHERE full_name = ? AND user_id = ?", (full_name, user["id"])).fetchone()
        )
        if existing and _fresh(existing, existing.get("pushed_at")):
            return {"repo": _public(existing), "cached": True}

        started = time.time()
        repo = fetch_repo(full_name)
        if existing and existing.get("pushed_at") == repo["pushed_at"] and existing.get("profile_json"):
            conn.execute("UPDATE github_repos SET fetched_at = ? WHERE id = ?", (db.now(), existing["id"]))
            conn.commit()
            return {"repo": _public(db.row_to_dict(conn.execute("SELECT * FROM github_repos WHERE id = ?", (existing["id"],)).fetchone())), "cached": True}

        profile, engine, degraded = llm.repo_profile(repo)
        if degraded:
            profile = fallback.repo_profile(repo)
            engine = fallback.MODEL_FALLBACK

        repo_id = existing["id"] if existing else db.new_id()
        payload_row = (
            repo_id, user["id"], repo["full_name"], repo["url"], repo["description"], repo["language"],
            repo["stars"], json.dumps(repo["topics"]), repo["branch"], repo["pushed_at"], repo["file_count"],
            json.dumps(repo["files"]), json.dumps(profile), engine, 1 if degraded else 0, db.now(), db.now(),
        )
        if existing:
            conn.execute(
                "UPDATE github_repos SET description=?, language=?, stars=?, topics_json=?, branch=?, pushed_at=?, file_count=?, files_json=?, profile_json=?, engine=?, degraded=?, fetched_at=? WHERE id=?",
                (repo["description"], repo["language"], repo["stars"], json.dumps(repo["topics"]), repo["branch"],
                 repo["pushed_at"], repo["file_count"], json.dumps(repo["files"]), json.dumps(profile), engine,
                 1 if degraded else 0, db.now(), repo_id),
            )
        else:
            conn.execute(
                "INSERT INTO github_repos (id, user_id, full_name, url, description, language, stars, topics_json, branch, pushed_at, file_count, files_json, profile_json, engine, degraded, fetched_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                payload_row,
            )
        conn.commit()
        row = db.row_to_dict(conn.execute("SELECT * FROM github_repos WHERE id = ?", (repo_id,)).fetchone())
        return {"repo": _public(row), "cached": False, "elapsed_ms": int((time.time() - started) * 1000)}
    finally:
        conn.close()


@router.get("/repos")
def list_repos(user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        rows = conn.execute("SELECT * FROM github_repos WHERE user_id = ? ORDER BY fetched_at DESC", (user["id"],)).fetchall()
        return {"repos": [_public(db.row_to_dict(r)) for r in rows]}
    finally:
        conn.close()


@router.delete("/repos/{repo_id}")
def delete_repo(repo_id: str, user: dict = Depends(current_user)):
    conn = db.connect()
    try:
        row = conn.execute("SELECT id FROM github_repos WHERE id = ? AND user_id = ?", (repo_id, user["id"])).fetchone()
        if not row:
            raise api_error(404, "not_found", "Repository not found.")
        conn.execute("DELETE FROM github_repos WHERE id = ?", (repo_id,))
        conn.commit()
        return {"deleted": True}
    finally:
        conn.close()
