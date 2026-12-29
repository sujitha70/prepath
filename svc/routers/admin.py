from fastapi import APIRouter, Depends

from svc import db, metrics
from svc.deps import admin_user
from svc.ml import insights, llm

router = APIRouter(prefix="/admin", tags=["admin"])

TARGETS = {
    "resume_ner": {"model": "DeBERTa-v3-base NER", "target": "Macro-F1 >= 0.85"},
    "rubric": {"model": "DeBERTa-v3 multi-task", "target": "QWK >= 0.75, MAE <= 0.65"},
    "interview_llm": {"model": "QLoRA Qwen-2.5-7B + FAISS RAG", "target": "BERTScore / claim-grounding rate"},
    "job_match": {"model": "bge-base bi-encoder + cross-encoder", "target": "Recall@10 +15% vs TF-IDF"},
    "scam": {"model": "DistilBERT + focal loss", "target": "Fraud F1 >= 0.88, PR-AUC >= 0.90"},
}


@router.get("/models/metrics")
def model_metrics(user: dict = Depends(admin_user)):
    conn = db.connect()
    try:
        rows = [db.row_to_dict(r) for r in conn.execute("SELECT * FROM model_evaluations ORDER BY created_at DESC").fetchall()]
        resume_runs = conn.execute("SELECT COUNT(*) AS n FROM resumes").fetchone()["n"]
        answers = conn.execute("SELECT COUNT(*) AS n FROM answers").fetchone()["n"]
    finally:
        conn.close()
    return {
        "status": "heuristic" if not llm.available() else "llm_served",
        "active_engine": llm.engine_label(),
        "trained_models": [],
        "targets": TARGETS,
        "evaluations": rows,
        "calibration": insights.calibration(conn),
        "live": {
            "resumes_analysed": resume_runs,
            "answers_scored": answers,
            "inference": metrics.summary(),
        },
        "note": (
            "No fine-tuned checkpoints are loaded yet. Phase 1 serves the same contracts from a hosted LLM "
            "plus deterministic pre-processing, so these numbers are not the spec's DL benchmarks."
        ),
    }
