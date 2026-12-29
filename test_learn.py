import httpx, json
c=httpx.Client(base_url="http://127.0.0.1:8002/api/v1", timeout=60)
print("health", c.get("/health").json()["engine"])
c.post("/auth/signup", json={"email":"learn@example.com","password":"StartStrong123","name":"L","target_role":"AI/ML Intern"})
with open("/tmp/prepath/sample_resume.pdf","rb") as f:
    d=c.post("/resumes", files={"file":("s.pdf", f, "application/pdf")}, data={"target_role":"AI/ML Intern","consent":"true"}).json()
rid=d["resume"]["id"]
def session(ans):
    r=c.post("/interviews", json={"resume_id": rid}); j=r.json()
    print("  difficulty:", j.get("difficulty",{}).get("level"), "| first Q topic:", j["question"]["topic"])
    iid=j["interview"]["id"]; q=j["question"]; n=0
    while q and n<4:
        r=c.post(f"/interviews/{iid}/answers", json={"question_id": q["id"], "text": ans}); q=r.json()["question"]; n+=1
    c.post(f"/interviews/{iid}/finish"); return iid
print("session 1"); session("We used Redis.")
print("session 2"); session("I do not remember, it was a team thing.")
d=c.get("/dashboard").json()
print("mastery:", [(m["topic"], m["attempts"], m["average"], m["level"]) for m in d["mastery"]][:4])
print("patterns:")
for p in d["patterns"]: print("   -", p["title"], "|", p["detail"][:90])
print("difficulty:", d["difficulty"])
