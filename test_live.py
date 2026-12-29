import httpx, json, sys
BASE="http://127.0.0.1:8001/api/v1"
c=httpx.Client(base_url=BASE, timeout=120)
r=c.get("/health"); print("health", r.json())
r=c.post("/auth/signup", json={"email":"prepath.smoke@example.com","password":"StartStrong123","name":"Smoke Test","target_role":"AI/ML Intern"})
print("signup", r.status_code)
if r.status_code==409:
    r=c.post("/auth/login", json={"email":"prepath.smoke@example.com","password":"StartStrong123"}); print("login", r.status_code)
with open("/tmp/prepath/sample_resume.pdf","rb") as f:
    r=c.post("/resumes", files={"file":("sample_resume.pdf", f, "application/pdf")}, data={"target_role":"AI/ML Intern","consent":"true"})
print("upload", r.status_code, r.text[:200] if r.status_code!=200 else "")
d=r.json(); rid=d["resume"]["id"]
print("score", d["resume"]["score"], d["resume"]["subscores"], "engine", d["resume"]["engine"], "claims", len(d["claims"]), "suggestions", len(d["suggestions"]))
print("summary:", d["resume"]["summary"][:200])
for cl in d["claims"][:5]: print("  claim:", cl["defense_status"], cl["text"][:70])
for s in d["suggestions"][:3]: print("  sug:", s["original"][:45], "->", s["suggested"][:55])
r=c.post("/interviews", json={"resume_id": rid}); print("interview", r.status_code)
if r.status_code==200:
    iv=r.json()["interview"]; q=r.json()["question"]; print("  Q1:", q["text"][:120]); print("  claim:", (q["claim"] or {}).get("text","")[:80])
    r=c.post(f"/interviews/{iv['id']}/answers", json={"question_id": q["id"], "text":"We built the orchestration layer with LangGraph because the old script re-ran every tool call. I measured the research loop end to end: 40% less manual time across 30 test users. The trade-off was stale memory, so we added a TTL and an invalidation event."})
    print("answer", r.status_code, json.dumps(r.json().get("evaluation",{}).get("rubric")) if r.status_code==200 else r.text[:200])
    ev=r.json().get("evaluation",{})
    print("  status", ev.get("defense_status"), "conf", ev.get("confidence"), "| improved:", (ev.get("improved_phrasing") or "")[:120])
    print("  missing:", ev.get("missing_concepts"))
    r=c.post(f"/interviews/{iv['id']}/finish"); print("finish", r.status_code, r.json() if r.status_code==200 else "")
    r=c.get(f"/interviews/{iv['id']}/report"); print("report", r.status_code, r.json().get("overall_score"), r.json().get("model_version"))
r=c.get("/dashboard"); print("dashboard", r.status_code, r.json().get("readiness"), r.json().get("engine"), r.json().get("llm_configured"))
# real email OTP to her gmail
r=c.post("/auth/signup", json={"email":"sujithabatchu07@gmail.com","password":"TempPrepPath123","name":"Sujitha Batchu"})
print("her signup", r.status_code, r.text[:120] if r.status_code not in (200,409) else "")
r=c.post("/auth/forgot", json={"email":"sujithabatchu07@gmail.com"})
print("forgot", r.status_code, json.dumps({k:v for k,v in r.json().items() if k!='dev_code'}))
