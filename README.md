# PrepPath

Resume defence and interview practice. Upload a resume, see every claim it makes, get a 0-100 score,
accept or reject line-by-line corrections, then defend those exact claims in an eight-question mock
interview and read a four-axis rubric report.

Built from the PrepPath product and technical spec v1.2. This repository is **Phase 1**.

## Stack

- `frontend/` — Next.js (App Router) + TypeScript + Tailwind CSS v4. Design tokens, fonts and layout follow
  spec section 5: warm off-white surfaces, 1px flat borders, Instrument Serif / Plus Jakarta Sans / Inter /
  JetBrains Mono, mono tabular numerals for every score, one ink-black primary action per screen.
- `backend/` — Python FastAPI (package `svc/`, deployed on Vercel as a Python function through `api/index.py`). SQLite locally, Postgres (Supabase) when `DATABASE_URL` is set, isolated in its
  own schema. Every model call goes through `backend/svc/ml/llm.py`.

## What Phase 1 covers

F1 sign up and profile · F2 resume upload, claim extraction, 0-100 score · F3 line-by-line corrections with
PDF export · F4 AI mock interview (4 project, 2 technical, 2 HR, grounded in extracted claims) · F5 feedback
report with the 4-axis rubric · F6 defense status per claim (Strong / Shaky / At Risk) with confidence ·
F20 privacy controls (delete resume, delete account, PII redaction before inference).

Phase 2-4 (quizzes, roadmap, job matching, scam detection, voice, Tenglish) are not built yet.

## Learning loop

Every answer is stored with its rubric scores, defense status, confidence and topic. From that history the
backend derives per-topic mastery (`topic_stats`), detects repeat-weak topics, the weakest rubric axis and
score-vs-confidence drift (`svc/ml/insights.py`), leads the next session with the weakest claims, and adjusts
the follow-up budget from the last three answers. The dashboard shows mastery and patterns; the admin view
shows calibration.

What does not change from data: the scoring model itself. It is an LLM prompt plus deterministic
pre-processing until the fine-tuned DeBERTa / QLoRA checkpoints in the spec are trained, which needs GPU time.

## Running locally

```bash
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn svc.main:app --port 8000

cd frontend
npm install
npm run dev
```

The frontend proxies `/api/*` to `BACKEND_URL` (default `http://127.0.0.1:8000`), so cookies work on one origin.

## Environment

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Hosted LLM for scoring, questions and feedback. Without it the app runs a deterministic offline engine and says so in the UI. |
| `GEMINI_MODEL` | Default `gemini-3.5-flash-lite`; `GEMINI_MODEL_FALLBACKS` is tried in order on overload. |
| `DATABASE_URL` | Postgres connection string. Unset means SQLite in `backend/data/`. |
| `PREPATH_DB_SCHEMA` | Schema used when `DATABASE_URL` is set (default `prepath`). |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Real email delivery for the forgot-password OTP. Unset means dev mode, code shown on screen. |
| `RESEND_API_KEY` | Alternative to SMTP. |
| `PREPATH_SECRET_KEY` | Session signing key; generated under `backend/data/` when unset. |
| `PREPATH_DEV` | `1` returns the OTP in the API response when no mail provider is configured. |
| `BACKEND_URL` | Frontend rewrite target for `/api/*`. |

## Tests

`frontend/e2e.mjs` drives a real browser through signup, upload, correction, PDF export, interview, report,
mobile layout and the forgot-password flow. `backend` has a smoke script for the API flows.
