import json
import httpx

BASE = "http://127.0.0.1:8011/api/v1"
c = httpx.Client(base_url=BASE, timeout=90)
print("health:", c.get("/health").json()["engine"])
email = "quiztest@example.com"
c.post("/auth/signup", json={"email": email, "password": "StartStrong123", "name": "Quiz Tester", "target_role": "AI/ML Intern"})
with open("/tmp/prepath/sample_resume.pdf", "rb") as f:
    scored = c.post("/resumes", files={"file": ("s.pdf", f, "application/pdf")}, data={"target_role": "AI/ML Intern", "consent": "true"}).json()
rid = scored["resume"]["id"]
print("resume score:", scored["resume"]["score"], "| engine:", scored["resume"].get("engine"))
claims = c.get(f"/resumes/{rid}").json()
claim_list = claims.get("claims") or []
print("claims:", len(claim_list), "| statuses:", {s: sum(1 for x in claim_list if x.get("defense_status") == s) for s in ("Strong", "Shaky", "At Risk")})

practice = c.get("/practice").json()
print("weak topics:", [(w["topic"], w.get("mastery"), w.get("at_risk"), w.get("shaky")) for w in practice["weak_topics"]])
topic = practice["weak_topics"][0]["topic"]

quiz = c.post("/quizzes", json={"topic": topic}).json()["quiz"]
print("quiz:", quiz["id"][:8], "| topic:", quiz["topic"], "| items:", quiz["question_count"], "| engine:", quiz.get("engine"))
print("first item:", quiz["questions"][0]["question"][:120])
print("claim-grounded:", all(q.get("claim_id") for q in quiz["questions"]))

# answer everything correctly by reading the stored key through the API is impossible (stripped),
# so submit a deliberately mixed attempt and check scoring moves.
answers = [{"item_id": q["id"], "choice": 0} for q in quiz["questions"]]
attempt = c.post(f"/quizzes/{quiz['id']}/attempts", json={"answers": answers}).json()
print("attempt score:", attempt["attempt"]["score"], "| topics:", [(t["topic"], t["quiz_score"], t["mastery_before"], t["mastery_now"]) for t in attempt["topics"]])
print("quiz average:", attempt["quiz_average"], "| attempts:", attempt["quiz_attempts"])

assessment = c.post("/quizzes", json={"type": "assessment"}).json()["quiz"]
print("assessment:", assessment["topic"], "| items:", assessment["question_count"], "| expires:", bool(assessment.get("expires_at")))

roadmap = c.get("/roadmap").json()
print("roadmap weeks:", [(w["week_no"], [s["topic"] for s in w["steps"]]) for w in roadmap["weeks"]])
print("first step:", json.dumps(roadmap["weeks"][0]["steps"][0], indent=None)[:300])

dash = c.get("/dashboard").json()
print("readiness:", dash["readiness"], "| quiz_average:", dash["quiz_average"], "| next_step:", dash["next_step"]["kind"])
print("mastery:", [(m["topic"], m["attempts"], m["average"], m["level"]) for m in dash["mastery"]])

# re-take with a perfect score to prove mastery moves
q2 = c.post("/quizzes", json={"topic": topic}).json()["quiz"]
key = None
# use the attempt feedback to learn the correct indices of a fresh quiz is not possible; instead answer
# using the previous attempt's feedback mapping (same topic -> new items). Submit all indices 1..3 variants:
best = None
for shift in range(4):
    a = [{"item_id": q["id"], "choice": (i + shift) % 4} for i, q in enumerate(q2["questions"])]
    res = c.post(f"/quizzes/{q2['id']}/attempts", json={"answers": a}).json()
    if best is None or res["attempt"]["score"] > best["attempt"]["score"]:
        best = res
print("best of 4 rotations:", best["attempt"]["score"])
print("mastery after:", [(t["topic"], t["mastery_before"], t["mastery_now"]) for t in best["topics"]])
dash2 = c.get("/dashboard").json()
print("readiness after:", dash2["readiness"], "| quiz_average:", dash2["quiz_average"])
rm = c.get("/roadmap").json()
print("roadmap order after quizzes:", [s["topic"] for w in rm["weeks"] for s in w["steps"]])
