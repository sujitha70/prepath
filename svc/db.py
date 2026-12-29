import json
import sqlite3
import uuid
from datetime import datetime, timezone

from svc import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student',
  target_role TEXT,
  grad_year INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS resumes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  file_path TEXT,
  file_name TEXT,
  raw_text TEXT,
  redacted_text TEXT,
  parsed_json TEXT,
  score REAL,
  subscores_json TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  parent_id TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS suggestions (
  id TEXT PRIMARY KEY,
  resume_id TEXT NOT NULL,
  section TEXT,
  original TEXT NOT NULL,
  suggested TEXT NOT NULL,
  reason TEXT,
  kind TEXT NOT NULL DEFAULT 'rewrite',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS claims (
  id TEXT PRIMARY KEY,
  resume_id TEXT NOT NULL,
  text TEXT NOT NULL,
  entity_type TEXT,
  section TEXT,
  defense_status TEXT,
  confidence_score REAL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS interviews (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  resume_id TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'mixed',
  status TEXT NOT NULL DEFAULT 'in_progress',
  overall_score REAL,
  summary_json TEXT,
  model_version TEXT,
  created_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  interview_id TEXT NOT NULL,
  claim_id TEXT,
  parent_question_id TEXT,
  text TEXT NOT NULL,
  topic TEXT,
  kind TEXT,
  order_no INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS answers (
  id TEXT PRIMARY KEY,
  question_id TEXT NOT NULL,
  interview_id TEXT NOT NULL,
  text TEXT NOT NULL,
  rubric_scores_json TEXT,
  score REAL,
  defense_status TEXT,
  confidence_score REAL,
  feedback_json TEXT,
  model_version TEXT,
  attempt_no INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS quizzes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  topic TEXT,
  type TEXT,
  questions_json TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS quiz_attempts (
  id TEXT PRIMARY KEY,
  quiz_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  answers_json TEXT,
  score REAL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS topic_stats (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  topic TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  total_score REAL NOT NULL DEFAULT 0,
  last_score REAL,
  prev_score REAL,
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS weak_topics (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  topic TEXT NOT NULL,
  level TEXT,
  last_tested_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS roadmap_steps (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  topic TEXT,
  week_no INTEGER,
  status TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS resources (
  id TEXT PRIMARY KEY,
  topic TEXT,
  type TEXT,
  title TEXT,
  url TEXT,
  embedding_id TEXT,
  checked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  source TEXT,
  external_id TEXT,
  title TEXT,
  company TEXT,
  location TEXT,
  skills TEXT,
  embedding_id TEXT,
  apply_url TEXT,
  expires_at TEXT,
  scam_probability REAL,
  risk_flag INTEGER,
  risk_tokens_json TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(source, external_id)
);
CREATE TABLE IF NOT EXISTS applications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  status TEXT,
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS job_reports (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  reason TEXT,
  status TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS github_repos (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  full_name TEXT NOT NULL,
  url TEXT,
  description TEXT,
  language TEXT,
  stars INTEGER NOT NULL DEFAULT 0,
  topics_json TEXT,
  branch TEXT,
  pushed_at TEXT,
  file_count INTEGER NOT NULL DEFAULT 0,
  files_json TEXT,
  profile_json TEXT,
  engine TEXT,
  degraded INTEGER NOT NULL DEFAULT 0,
  fetched_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS model_evaluations (
  id TEXT PRIMARY KEY,
  model_name TEXT,
  version TEXT,
  dataset_split TEXT,
  metrics_json TEXT,
  evaluated_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_resumes_user ON resumes(user_id);
CREATE INDEX IF NOT EXISTS idx_claims_resume ON claims(resume_id);
CREATE INDEX IF NOT EXISTS idx_suggestions_resume ON suggestions(resume_id);
CREATE INDEX IF NOT EXISTS idx_questions_interview ON questions(interview_id);
CREATE INDEX IF NOT EXISTS idx_answers_interview ON answers(interview_id);
CREATE INDEX IF NOT EXISTS idx_interviews_user ON interviews(user_id);
CREATE INDEX IF NOT EXISTS idx_applications_user ON applications(user_id);
CREATE INDEX IF NOT EXISTS idx_pwreset_user ON password_resets(user_id);
CREATE INDEX IF NOT EXISTS idx_topic_stats_user ON topic_stats(user_id);
CREATE INDEX IF NOT EXISTS idx_repos_user ON github_repos(user_id);
"""


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id() -> str:
    return str(uuid.uuid4())


# Columns added after the first deploy. ALTER is a no-op when they already exist.
EXTRA_COLUMNS = {
    "jobs": [("remote", "INTEGER"), ("description", "TEXT"), ("posted_at", "TEXT"), ("fetched_at", "TEXT"), ("job_type", "TEXT")],
    # Tenglish mode (F18): the answer as she wrote it, plus how the conversion went.
    "answers": [("raw_text", "TEXT"), ("normalized_json", "TEXT")],
    # GitHub project questions (F17).
    "interviews": [("repo_id", "TEXT")],
    "questions": [("source", "TEXT")],
}


def migrate(conn) -> None:
    """Add columns that arrived after a table was first created.

    Each statement commits or rolls back on its own: in Postgres a failed ALTER
    aborts the transaction, and without the rollback every later column in this
    loop would silently fail too.
    """
    for table, columns in EXTRA_COLUMNS.items():
        for name, kind in columns:
            try:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN {name} {kind}")
                conn.commit()
            except Exception:
                try:
                    conn.rollback()
                except Exception:
                    pass


USE_POSTGRES = config.DATABASE_URL.startswith("postgres")


class PgConnection:
    """Thin adapter so the routers can keep using sqlite-style `?` placeholders."""

    def __init__(self, conn):
        self._conn = conn

    def execute(self, sql: str, params=()):
        return self._conn.execute(sql.replace("?", "%s"), params)

    def executemany(self, sql: str, seq):
        # psycopg3 puts executemany on the cursor, not the connection.
        with self._conn.cursor() as cur:
            cur.executemany(sql.replace("?", "%s"), seq)

    def executescript(self, script: str) -> None:
        for statement in script.split(";"):
            if statement.strip():
                self._conn.execute(statement)

    def commit(self) -> None:
        self._conn.commit()

    def rollback(self) -> None:
        self._conn.rollback()

    def close(self) -> None:
        self._conn.close()


def connect():
    if USE_POSTGRES:
        import psycopg
        from psycopg.rows import dict_row

        conn = psycopg.connect(config.DATABASE_URL, row_factory=dict_row, connect_timeout=20)
        conn.execute(f"SET search_path TO {config.DB_SCHEMA}, public")
        return PgConnection(conn)
    conn = sqlite3.connect(config.DB_PATH, check_same_thread=False, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db() -> None:
    if USE_POSTGRES:
        import psycopg

        with psycopg.connect(config.DATABASE_URL, autocommit=True, connect_timeout=20) as admin:
            admin.execute(f"CREATE SCHEMA IF NOT EXISTS {config.DB_SCHEMA}")
    conn = connect()
    try:
        # Two serverless instances can cold-start together and race on CREATE TABLE
        # (Postgres answers with "already exists" or a duplicate key on its catalog).
        # The other instance created it, so retry once and carry on.
        for attempt in (1, 2):
            try:
                conn.executescript(SCHEMA)
                conn.commit()
                break
            except Exception as exc:  # noqa: BLE001 - inspected below
                message = str(exc).lower()
                raced = "already exists" in message or "duplicate key" in message
                try:
                    conn.rollback()
                except Exception:
                    pass
                if not raced or attempt == 2:
                    raise
        migrate(conn)
    finally:
        conn.close()


JSON_FIELDS = ("parsed_json", "subscores_json", "rubric_scores_json", "feedback_json", "summary_json", "questions_json", "answers_json", "metrics_json", "risk_tokens_json", "normalized_json", "files_json", "profile_json", "topics_json")


def row_to_dict(row) -> dict | None:
    if row is None:
        return None
    d = dict(row)
    for k in JSON_FIELDS:
        if k in d and isinstance(d[k], str) and d[k]:
            try:
                d[k] = json.loads(d[k])
            except Exception:
                pass
    return d
