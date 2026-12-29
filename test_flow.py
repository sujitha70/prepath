import json, sys, httpx

BASE = "http://127.0.0.1:8000/api/v1"
ok = True
def check(name, cond, extra=""):
    global ok
    print(("PASS " if cond else "FAIL ") + name + (" | " + str(extra)[:300] if extra else ""))
    if not cond: ok = False

c = httpx.Client(base_url=BASE, timeout=60)

r = c.get("/health"); check("health", r.status_code == 200, r.text[:200])
print("   health:", r.json())

r = c.post("/auth/signup", json={"email":"test.sujitha@example.com","password":"StartStrong123","name":"Sujitha Batchu","target_role":"AI/ML Intern"})
check("signup", r.status_code == 200, r.text[:200])
if r.status_code == 409:
    r = c.post("/auth/login", json={"email":"test.sujitha@example.com","password":"StartStrong123"})
    check("login existing", r.status_code == 200, r.text[:200])
user = r.json()["user"]; print("   user:", user["email"], user["role"])

r = c.get("/dashboard"); check("dashboard empty", r.status_code == 200 and r.json()["next_step"]["kind"] == "upload", r.text[:200])
print("   next_step:", r.json()["next_step"]["title"], "| readiness", r.json()["readiness"])

# upload without consent should fail
with open("/tmp/prepath/sample_resume.pdf","rb") as f:
    r = c.post("/resumes", files={"file":("sample_resume.pdf", f, "application/pdf")}, data={"target_role":"AI/ML Intern","consent":"false"})
check("consent enforced", r.status_code == 422 and r.json()["code"]=="consent_required", r.text[:200])

with open("/tmp/prepath/sample_resume.pdf","rb") as f:
    r = c.post("/resumes", files={"file":("sample_resume.pdf", f, "application/pdf")}, data={"target_role":"AI/ML Intern","consent":"true"})
check("resume upload", r.status_code == 200, r.text[:300])
data = r.json(); resume = data["resume"]; rid = resume["id"]
print("   score:", resume["score"], resume["subscores"], "| engine:", resume["engine"], "| claims:", len(data["claims"]), "| suggestions:", len(data["suggestions"]))
print("   summary:", resume["summary"])
for cl in data["claims"][:6]: print("   claim:", cl["defense_status"], round(cl["confidence_score"] or 0,2), cl["text"][:70])
for s in data["suggestions"]: print("   suggestion:", s["kind"], "|", s["original"][:50], "->", s["suggested"][:50])

sid = data["suggestions"][0]["id"]
r = c.patch(f"/suggestions/{sid}", json={"status":"accepted"}); check("accept suggestion", r.status_code==200 and r.json()["suggestion"]["status"]=="accepted", r.text[:150])
r = c.get(f"/resumes/{rid}/export"); check("export pdf", r.status_code==200 and r.content[:4]==b"%PDF", f"{r.status_code} {len(r.content)} bytes")
open("/tmp/prepath/exported_resume.pdf","wb").write(r.content)

r = c.get("/dashboard"); d = r.json()
check("dashboard after upload", r.status_code==200 and d["resume"]["score"] is not None and d["next_step"]["kind"]=="interview", json.dumps(d["next_step"]))
print("   readiness:", d["readiness"], "| focus:", [(f["status"], f["text"][:30]) for f in d["focus"]])

r = c.post("/interviews", json={"resume_id": rid})
check("interview create", r.status_code==200, r.text[:300])
iv = r.json()["interview"]; q = r.json()["question"]; iid = iv["id"]
print("   questions:", iv["total_questions"], "| first:", q["text"][:110])
print("   claim under scrutiny:", (q["claim"] or {}).get("text"))

weak = "We used Redis."
strong = ("We built the orchestration layer with LangGraph because the previous script re-ran every tool call. "
          "I measured the research loop end to end: 40% less manual time across 30 test users. "
          "The trade-off was stale memory, so we added a TTL and an invalidation event.")
answers = [weak, strong, weak, strong]
for i, ans in enumerate(answers):
    if not q: break
    r = c.post(f"/interviews/{iid}/answers", json={"question_id": q["id"], "text": ans})
    check(f"answer {i+1}", r.status_code==200, r.text[:200])
    if r.status_code != 200: break
    ev = r.json()["evaluation"]
    print(f"   Q{q['order_no']} eval:", ev["rubric"], ev["defense_status"], ev["score"], "| next:", (r.json()["question"] or {}).get("text","")[:70])
    q = r.json()["question"]

r = c.post(f"/interviews/{iid}/finish"); check("finish", r.status_code==200, r.text[:200])
print("   finish:", r.json())

r = c.get(f"/interviews/{iid}/report"); rep = r.json()
check("report", r.status_code==200 and rep["answered"]>=1 and rep["overall_score"] is not None, json.dumps(rep["defense_counts"]))
print("   report overall:", rep["overall_score"], "| model:", rep["model_version"], "| items:", len(rep["items"]))

r = c.get("/dashboard"); d = r.json()
print("   dashboard readiness:", d["readiness"], "| resume:", d["resume"]["score"], "| interview:", (d["interview"] or {}).get("score"), "| next:", d["next_step"]["kind"])
check("dashboard after interview", d["interview"] is not None and d["interview"]["status"]=="completed")

# rate limit: 3 interviews per day
codes = []
for _ in range(3):
    rr = c.post("/interviews", json={"resume_id": rid}); codes.append(rr.status_code)
check("daily interview limit", 429 in codes, codes)

# forgot password flow
r = c.post("/auth/forgot", json={"email":"test.sujitha@example.com"}); check("forgot", r.status_code==200, r.text[:250])
body = r.json(); print("   forgot:", {k:v for k,v in body.items() if k!='dev_code'})
code = body.get("dev_code")
r = c.post("/auth/reset", json={"email":"test.sujitha@example.com","code":"000000","new_password":"NewPass1234"})
check("wrong code rejected", r.status_code==400, r.text[:120])
if code:
    r = c.post("/auth/reset", json={"email":"test.sujitha@example.com","code":code,"new_password":"NewPass1234"})
    check("reset with code", r.status_code==200, r.text[:150])
    r = c.post("/auth/login", json={"email":"test.sujitha@example.com","password":"NewPass1234"})
    check("login new password", r.status_code==200, r.text[:150])
    r = c.post("/auth/login", json={"email":"test.sujitha@example.com","password":"StartStrong123"})
    check("old password dead", r.status_code==401, r.text[:120])

r = c.get("/admin/models/metrics"); check("admin forbidden for student", r.status_code==403, r.text[:120])
r = c.get("/me"); check("me", r.status_code==200, r.text[:120])

print("\nRESULT:", "ALL PASS" if ok else "FAILURES PRESENT")
sys.exit(0 if ok else 1)
