import httpx, json
c=httpx.Client(base_url="http://127.0.0.1:8001/api/v1", timeout=150)
print("health", c.get("/health").json())
r=c.post("/auth/signup", json={"email":"prepath.smoke@example.com","password":"StartStrong123","name":"Smoke","target_role":"AI/ML Intern"})
print("signup", r.status_code)
if r.status_code==409: print("login", c.post("/auth/login", json={"email":"prepath.smoke@example.com","password":"StartStrong123"}).status_code)
with open("/tmp/prepath/sample_resume.pdf","rb") as f:
    r=c.post("/resumes", files={"file":("sample_resume.pdf", f, "application/pdf")}, data={"target_role":"AI/ML Intern","consent":"true"})
print("upload", r.status_code)
if r.status_code==200:
    d=r.json(); print("score", d["resume"]["score"], d["resume"]["subscores"], "| engine", d["resume"]["engine"], "| claims", len(d["claims"]), "| sug", len(d["suggestions"]))
    print("summary:", d["resume"]["summary"][:180])
    print("sample claim:", d["claims"][0]["defense_status"], d["claims"][0]["text"][:70])
    print("sample sug:", d["suggestions"][0]["suggested"][:90] if d["suggestions"] else "none")
else: print(r.text[:300])
r=c.post("/auth/forgot", json={"email":"sujithabatchu07@gmail.com"})
print("forgot(real email)", r.status_code, {k:v for k,v in r.json().items() if k!="dev_code"})
