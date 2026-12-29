"""Deterministic offline engine.

Used when no hosted LLM key is configured, and as the graceful-degradation path when
the LLM call fails or returns invalid JSON (spec section 10). It never invents facts:
every output is derived from the resume text or the user's own answer.
"""
import math
import re

MODEL_FALLBACK = "offline-heuristic-v1"

TECH_TERMS = [
    "python", "java", "javascript", "typescript", "c++", "c", "react", "next.js", "nextjs", "node.js",
    "node", "express", "fastapi", "flask", "django", "sql", "postgresql", "postgres", "mysql", "sqlite",
    "mongodb", "supabase", "redis", "langchain", "langgraph", "llamaindex", "rag", "llm", "llms",
    "gemini", "openai", "gpt", "pytorch", "tensorflow", "scikit-learn", "sklearn", "pandas", "numpy",
    "streamlit", "gradio", "docker", "kubernetes", "aws", "gcp", "azure", "git", "github", "tailwind",
    "html", "css", "chromadb", "faiss", "huggingface", "hugging face", "deberta", "bert", "transformer",
    "transformers", "rest", "api", "apis", "graphql", "ci/cd", "linux", "streamlit cloud", "vercel",
]

ACTION_VERBS = [
    "built", "designed", "developed", "implemented", "led", "created", "launched", "improved",
    "reduced", "increased", "optimized", "automated", "deployed", "integrated", "shipped", "architected",
    "engineered", "migrated", "scaled", "trained", "fine-tuned", "evaluated", "analyzed", "wrote",
]

VAGUE_PHRASES = ["responsible for", "worked on", "helped with", "assisted in", "involved in", "participated in", "was part of"]

METRIC_RE = re.compile(
    r"(\d+(?:\.\d+)?\s*(?:%|percent|x|k\b|m\b|ms\b|s\b|sec|seconds|minutes|hours|users|customers|rows|records|requests|queries|downloads|stars))|(\b\d{2,}\b)",
    re.IGNORECASE,
)

STOPWORDS = set(
    """a an the and or but if then than that this these those of in on at to for from with without by as is are was were be been being
    i we you they he she it my our your their its do does did done have has had can could should would will shall may might must not no
    about into over under more most very much many few some any all each other such own same so too also just only because while during
    how what when where which who whom why there here""".split()
)


def _tokens(text: str) -> list[str]:
    return [t for t in re.findall(r"[a-zA-Z][a-zA-Z+.#/-]*", text.lower()) if t not in STOPWORDS and len(t) > 1]


def _has_metric(text: str) -> bool:
    return bool(METRIC_RE.search(text))


def _has_action_verb(text: str) -> bool:
    low = text.lower()
    return any(low.startswith(v) or f" {v} " in f" {low} " for v in ACTION_VERBS)


def _has_vague(text: str) -> bool:
    low = text.lower()
    return any(p in low for p in VAGUE_PHRASES)


def _tech_in(text: str) -> list[str]:
    low = text.lower()
    found = []
    for term in TECH_TERMS:
        if re.search(r"(?<![a-z0-9])" + re.escape(term) + r"(?![a-z0-9])", low):
            found.append(term)
    return found


def _clamp(value: float, low: float = 0.0, high: float = 100.0) -> float:
    return max(low, min(high, value))


def extract_claims(sections: list[dict]) -> list[dict]:
    claims: list[dict] = []
    seen: set[str] = set()

    def add(text: str, entity_type: str, section: str) -> None:
        key = text.strip().lower()
        if not key or key in seen or len(key) < 6:
            return
        seen.add(key)
        claims.append({"text": text.strip(), "entity_type": entity_type, "section": section})

    for sec in sections:
        name = sec["section"]
        lines = [l["text"] for l in sec["lines"]]
        if name == "projects":
            for line in lines:
                if not line:
                    continue
                techs = _tech_in(line)
                title_like = (
                    not _has_metric(line)
                    and len(line) < 70
                    and not _has_action_verb(line)
                    and not _has_vague(line)
                    and not line.lower().startswith(("built", "developed", "created", "designed", "engineered"))
                )
                if title_like:
                    continue  # a project title is a heading, not a claim to defend
                if _has_metric(line) or techs or _has_action_verb(line):
                    add(line, "project" if (_has_metric(line) or not techs) else "tool", name)
        elif name in ("experience", "activities"):
            for line in lines:
                if _has_metric(line) or _has_action_verb(line):
                    add(line, "role", name)
        elif name == "skills":
            for line in lines:
                for term in _tech_in(line):
                    add(term, "skill", name)
        elif name in ("achievements", "certifications"):
            for line in lines:
                if _has_metric(line) or len(line) > 15:
                    add(line, "metric" if _has_metric(line) else "role", name)

    # A skill listed only in a skills block is inherently shakier than the same skill
    # used inside a project bullet that carries a measurable outcome.
    used_with_metric: set[str] = set()
    for sec in sections:
        if sec["section"] not in ("projects", "experience", "activities"):
            continue
        for line in sec["lines"]:
            if _has_metric(line["text"]):
                used_with_metric.update(_tech_in(line["text"]))

    for claim in claims:
        if claim["entity_type"] == "skill":
            if claim["text"].lower() in used_with_metric:
                claim["defense_status"] = "Strong"
                claim["confidence"] = 0.82
            else:
                claim["defense_status"] = "Shaky"
                claim["confidence"] = 0.61
            continue
        status, confidence = classify_claim(claim["text"])
        claim["defense_status"] = status
        claim["confidence"] = confidence
    return claims[:40]


def classify_claim(text: str) -> tuple[str, float]:
    metric = _has_metric(text)
    techs = _tech_in(text)
    vague = _has_vague(text)
    verbs = _has_action_verb(text)
    words = len(text.split())
    score = 0.0
    score += 1.4 if metric else 0.0
    score += 1.1 if techs else 0.0
    score += 0.7 if verbs else 0.0
    score += 0.4 if words >= 12 else -0.4
    score -= 1.3 if vague else 0.0
    if score >= 2.4:
        return "Strong", round(min(0.95, 0.74 + score * 0.045), 2)
    if score >= 1.2:
        return "Shaky", round(0.62 + score * 0.03, 2)
    return "At Risk", round(0.58 + max(0.0, 1.2 - score) * 0.04, 2)


def score_resume(sections: list[dict], claims: list[dict], target_role: str) -> dict:
    bullets = [l["text"] for s in sections for l in s["lines"] if l["bullet"]]
    all_lines = [l["text"] for s in sections for l in s["lines"]]
    body = bullets or all_lines

    if body:
        with_metric = sum(1 for b in body if _has_metric(b))
        with_verb = sum(1 for b in body if _has_action_verb(b))
        vague = sum(1 for b in body if _has_vague(b))
        avg_words = sum(len(b.split()) for b in body) / len(body)
        impact = 40 + 42 * (with_metric / len(body)) + 14 * (with_verb / len(body))
        clarity = 88 - 22 * (vague / len(body)) - (18 if avg_words > 26 else 0) - (10 if avg_words < 6 else 0)
    else:
        impact, clarity, avg_words = 35, 55, 0

    present = {s["section"] for s in sections}
    needed = ["education", "skills", "projects", "experience", "summary"]
    structure = 45 + 11 * len([n for n in needed if n in present])
    if not any(s["section"] == "header" for s in sections):
        structure -= 8

    skills = [c for c in claims if c["entity_type"] == "skill"]
    projects = [c for c in claims if c["entity_type"] == "project"]
    coverage = 35 + min(30, len(skills) * 2.5) + min(20, len(projects) * 5)
    role_terms = [t for t in _tokens(target_role or "") if len(t) > 2]
    if role_terms:
        resume_text = " ".join(all_lines).lower()
        hits = sum(1 for t in role_terms if t in resume_text)
        coverage += 15 * (hits / len(role_terms))
    coverage = _clamp(coverage)

    impact = _clamp(impact)
    clarity = _clamp(clarity)
    structure = _clamp(structure)
    total = round(0.34 * impact + 0.21 * clarity + 0.19 * structure + 0.26 * coverage)
    strong = sum(1 for c in claims if c["defense_status"] == "Strong")
    shaky = sum(1 for c in claims if c["defense_status"] == "Shaky")
    risky = sum(1 for c in claims if c["defense_status"] == "At Risk")
    summary = (
        f"{len(claims)} claims extracted: {strong} strong, {shaky} shaky, {risky} at risk. "
        f"{with_metric if body else 0} of {len(body)} bullets carry a measurable outcome."
    )
    strengths = []
    if strong:
        strengths.append(f"{strong} claims are backed by a metric and a named tool.")
    if "skills" in present and "projects" in present:
        strengths.append("Skills and projects sections are both present, so claims can be traced.")
    if with_metric and body and with_metric / len(body) >= 0.4:
        strengths.append("Most bullets include a number a recruiter can check.")
    risks = []
    if risky:
        risks.append(f"{risky} claims have no metric or named tool and will be hard to defend.")
    if body and with_metric / len(body) < 0.3:
        risks.append("Fewer than a third of bullets carry a measurable outcome.")
    if "summary" not in present:
        risks.append("No summary section, so the target role is not stated up front.")
    return {
        "score": total,
        "subscores": {
            "impact": round(impact),
            "clarity": round(clarity),
            "structure": round(structure),
            "coverage": round(coverage),
        },
        "summary": summary,
        "strengths": strengths[:3],
        "risks": risks[:3],
    }


def suggestions(sections: list[dict]) -> list[dict]:
    out: list[dict] = []
    for sec in sections:
        if sec["section"] in ("header", "education"):
            continue
        for line in sec["lines"]:
            text = line["text"]
            low = text.lower()
            replacement = None
            reason = None
            for phrase, verb in (("responsible for ", "Led "), ("worked on ", "Built "), ("helped with ", "Contributed to "), ("assisted in ", "Delivered "), ("involved in ", "Drove "), ("participated in ", "Contributed to ")):
                if low.startswith(phrase):
                    replacement = verb + text[len(phrase):]
                    reason = f"'{phrase.strip()}' describes a duty. Lead with what you did."
                    break
            if replacement is None and low.startswith("i "):
                replacement = text[2:3].upper() + text[2:]
                reason = "Resume bullets drop the first person and start with a verb."
            if replacement:
                out.append({"section": sec["section"], "original": text, "suggested": replacement, "reason": reason, "kind": "rewrite"})
            elif not _has_metric(text) and len(text.split()) >= 6 and sec["section"] in ("projects", "experience", "activities"):
                out.append({
                    "section": sec["section"],
                    "original": text,
                    "suggested": text,
                    "reason": "No measurable outcome. Add a number you can defend (latency, accuracy, users) before the interviewer asks for one.",
                    "kind": "note",
                })
    return out[:12]


def repo_profile(repo: dict) -> dict:
    """Deterministic repo profile: what the files themselves prove, nothing more."""
    files = repo.get("files") or []
    paths = [f["path"] for f in files]
    exts = {}
    for f in files:
        ext = ("." + f["path"].rsplit(".", 1)[-1].lower()) if "." in f["path"] else ""
        exts[ext] = exts.get(ext, 0) + 1
    top = sorted(exts.items(), key=lambda kv: -kv[1])[:4]
    stack = [repo.get("language")] if repo.get("language") else []
    stack += [ext for ext, _ in top if ext and ext not in (".md", ".txt")]
    return {
        "summary": f"{repo.get('full_name')} is a {repo.get('language') or 'source'} repository with {repo.get('file_count') or len(paths)} files. Read: {', '.join(paths[:6])}.",
        "stack": [s for s in dict.fromkeys(stack) if s][:6],
        "entry_points": paths[:3],
        "notable": [f["path"] for f in files if f.get("code")][:4],
        "question_seeds": [f"Walk me through {p}." for p in paths[:3]],
    }


def repo_questions(repo: dict, n: int = 3) -> list[dict]:
    """Questions grounded in real file paths, so the offline engine cannot invent code."""
    name = repo.get("full_name") or "your repository"
    files = [f["path"] for f in (repo.get("files") or []) if f.get("path")]
    stack = (repo.get("profile_json") or {}).get("stack") if isinstance(repo.get("profile_json"), dict) else None
    language = repo.get("language") or (stack[0] if stack else "the main language")
    out: list[dict] = []
    if files:
        out.append({
            "text": f'In {name}, {files[0]} is one of the first files a reader opens. What is it responsible for, and which other files depend on it?',
            "topic": "Repo: structure", "kind": "project", "claim_text": None, "source": "repo",
        })
    if len(files) > 1:
        out.append({
            "text": f'Pick the hardest part of {files[1]} in {name}. How does it work, and what would break if you removed it?',
            "topic": "Repo: code walkthrough", "kind": "project", "claim_text": None, "source": "repo",
        })
    out.append({
        "text": f'{name} is written mostly in {language}. Which design decision in it are you least sure about today, and why?',
        "topic": "Repo: decisions", "kind": "project", "claim_text": None, "source": "repo",
    })
    return out[:n]


def generate_questions(claims: list[dict], target_role: str, repo: dict | None = None) -> list[dict]:
    projects = [c for c in claims if c["entity_type"] == "project"]
    skills = [c for c in claims if c["entity_type"] == "skill"]
    role = target_role or "the role"
    templates = [
        ("project", 'You claim: "{claim}". Walk me through how you built it and exactly which part you owned.'),
        ("project", 'You claim: "{claim}". What was the hardest technical decision there, and what did you trade away?'),
        ("project", 'You claim: "{claim}". How did you measure that result, and what was the baseline?'),
        ("project", 'You claim: "{claim}". If traffic grew 10x tomorrow, what breaks first in your design?'),
    ]
    questions: list[dict] = []
    repo_block = repo_questions(repo, 3) if repo else []
    project_slots = 4 - len(repo_block)
    for i in range(project_slots):
        claim = projects[i % len(projects)] if projects else None
        text = templates[i][1].format(claim=(claim["text"] if claim else "your main project"))
        questions.append({"text": text, "topic": "Project Defense", "kind": "project", "claim_text": claim["text"] if claim else None, "source": "resume"})
    questions = repo_block + questions
    tech_skill = skills[0]["text"] if skills else "your strongest skill"
    tech_skill2 = skills[1]["text"] if len(skills) > 1 else tech_skill
    questions.append({"text": f'Explain how "{tech_skill}" works under the hood, and name one place in your projects where you relied on it.', "topic": f"Technical: {tech_skill}", "kind": "technical", "claim_text": tech_skill, "source": "resume"})
    questions.append({"text": f'For {role}: compare "{tech_skill}" with "{tech_skill2}". When would you pick one over the other?', "topic": f"Technical: {tech_skill}", "kind": "technical", "claim_text": tech_skill2, "source": "resume"})
    questions.append({"text": "Tell me about a time a project broke close to a deadline. What did you do, and what did you change afterwards?", "topic": "Behavioural", "kind": "hr", "claim_text": None, "source": "resume"})
    questions.append({"text": f"Why {role}, and what do you want to be doing two years from now?", "topic": "Motivation", "kind": "hr", "claim_text": None, "source": "resume"})
    return questions


def evaluate_answer(question: str, claim: str | None, answer: str) -> dict:
    ans_tokens = _tokens(answer)
    q_tokens = set(_tokens((question or "") + " " + (claim or "")))
    words = len(answer.split())
    sentences = [s for s in re.split(r"[.!?]+", answer) if s.strip()]
    avg_sentence = words / max(1, len(sentences))

    overlap = len(set(ans_tokens) & q_tokens) / max(1, len(q_tokens)) if q_tokens else 0.0
    relevance = _clamp(1.2 + overlap * 9.5 + min(1.2, words / 90), 0, 5)

    structure_markers = ["because", "trade-off", "tradeoff", "instead", "measured", "result", "first", "then", "however", "so that", "reason", "test", "benchmark", "baseline"]
    marker_hits = sum(1 for m in structure_markers if m in answer.lower())
    numbers = len(re.findall(r"\d+(?:\.\d+)?\s*(?:%|ms|s\b|x\b|users|rows)?", answer))
    depth = _clamp(1.0 + marker_hits * 0.55 + min(1.6, numbers * 0.5) + min(1.2, words / 110), 0, 5)

    filler = ["um", "uh", "basically", "like i said", "you know", "sort of", "kind of"]
    filler_hits = sum(answer.lower().count(f) for f in filler)
    clarity = _clamp(4.9 - filler_hits * 0.45 - (0.9 if avg_sentence > 32 else 0) - (0.7 if words < 25 else 0), 0, 5)

    concreteness = 0.6 if numbers else 0.0
    correctness = _clamp(1.3 + overlap * 5.2 + concreteness + min(0.8, words / 160), 0, 5)

    scores = {
        "correctness": round(correctness, 1),
        "depth": round(depth, 1),
        "clarity": round(clarity, 1),
        "relevance": round(relevance, 1),
    }
    avg = sum(scores.values()) / 4
    if avg >= 3.9:
        defense = "Strong"
    elif avg >= 2.9:
        defense = "Shaky"
    else:
        defense = "At Risk"

    missing = [t for t in sorted(q_tokens) if len(t) > 3 and t not in ans_tokens][:4]
    first = sentences[0].strip() if sentences else answer.strip()[:120]
    improved = f"{first}."
    if numbers == 0:
        improved += " Close with the measured result (latency, accuracy, users) so the claim is verifiable."
    if marker_hits < 2:
        improved += " Name the trade-off you accepted and why."

    return {
        "rubric": scores,
        "score": round(avg / 5 * 100, 1),
        "defense_status": defense,
        "confidence": 0.55,
        "missing_concepts": missing,
        "improved_phrasing": improved.strip(),
        "reasoning": (
            f"Answer is {words} words with {numbers} concrete number(s) and {marker_hits} reasoning marker(s). "
            f"Overlap with the claim is {round(overlap * 100)}%. Offline heuristic scoring, so treat the number as a prompt to re-read, not a verdict."
        ),
    }
