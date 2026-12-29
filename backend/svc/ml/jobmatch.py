"""Phase 3: real job listings, matched against the candidate's own claims.

Sources are free, public, permitted JSON APIs: Remotive, Arbeitnow, Jobicy and
Remote OK. No scraping, no paid key. Each listing keeps its source name and the
original apply URL, which is also what those APIs ask for in return.

Honest about the matching: this is weighted skill-and-claim overlap, not a trained
bi-encoder. The UI says so. What it does well is telling her which skills a listing
wants that her resume never claims, and which of her claims are too thin to defend
in that interview.
"""
import html
import re
from datetime import datetime, timezone

import httpx

from svc.ml import fallback

TIMEOUT = 12.0
USER_AGENT = "PrepPath/1.0 (resume interview practice; contact via app)"

SENIOR_RE = re.compile(r"\b(senior|staff|principal|director|head of|vp|lead|manager|architect)\b", re.IGNORECASE)
STUDENT_OK_RE = re.compile(r"\b(intern|internship|junior|graduate|entry.level|trainee|associate|fresher)\b", re.IGNORECASE)

FEE_PATTERNS = [
    r"registration fee", r"security deposit", r"training fee", r"pay(?:ment)? (?:a |the )?fee",
    r"deposit (?:amount|of)", r"buy (?:your own )?laptop", r"pay for (?:the )?training",
    r"refundable (?:fee|deposit)", r"processing (?:fee|charge)", r"₹\s?\d{3,}", r"\$\s?\d{2,} ?(?:fee|deposit)",
]
CONTACT_PATTERNS = [r"whatsapp only", r"telegram only", r"dm on instagram", r"contact on whatsapp"]
HYPE_PATTERNS = [r"no experience (?:needed|required)", r"earn (?:up to )?₹?\$?\d+ ?(?:k|lpa|lakh)", r"work from home.*earn", r"unlimited earning"]


def _iso(value) -> str:
    """Epoch seconds or an ISO string; never a raw number in the UI."""
    if value is None or value == "":
        return ""
    if isinstance(value, (int, float)):
        try:
            return datetime.fromtimestamp(float(value), tz=timezone.utc).date().isoformat()
        except Exception:
            return ""
    text = str(value)
    if text.isdigit():
        try:
            return datetime.fromtimestamp(float(text), tz=timezone.utc).date().isoformat()
        except Exception:
            return ""
    return text[:40]


def _text(value: str | None) -> str:
    if not value:
        return ""
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", value))).strip()


def _terms_in(text: str) -> set[str]:
    lowered = (text or "").lower()
    found = set()
    for term in fallback.TECH_TERMS:
        if len(term) <= 2:
            continue
        if re.search(r"(?<![a-z0-9])" + re.escape(term) + r"(?![a-z0-9+#])", lowered):
            found.add(term)
    return found


def risk_of(title: str, description: str) -> tuple[int, float, list[str]]:
    blob = f"{title} {description}".lower()
    hits = []
    for pattern in FEE_PATTERNS:
        match = re.search(pattern, blob)
        if match:
            hits.append(match.group(0))
    for pattern in CONTACT_PATTERNS:
        match = re.search(pattern, blob)
        if match:
            hits.append(match.group(0))
    for pattern in HYPE_PATTERNS:
        match = re.search(pattern, blob)
        if match:
            hits.append(match.group(0))
    if not hits:
        return 0, 0.0, []
    probability = min(0.95, 0.45 + 0.15 * len(hits))
    return 1, round(probability, 2), hits[:5]


def _normalise(source: str, item: dict) -> dict | None:
    if source == "remotive":
        title = item.get("title")
        company = item.get("company_name")
        description = _text(item.get("description"))
        tags = [str(t) for t in (item.get("tags") or [])]
        location = item.get("candidate_required_location") or "Remote"
        url = item.get("url")
        posted = item.get("publication_date")
        job_type = item.get("job_type") or ""
        external_id = str(item.get("id") or url or "")
    elif source == "arbeitnow":
        title = item.get("title")
        company = item.get("company_name")
        description = _text(item.get("description"))
        tags = [str(t) for t in (item.get("tags") or [])]
        location = item.get("location") or ("Remote" if item.get("remote") else "")
        url = item.get("url")
        posted = item.get("created_at")
        job_type = ", ".join(item.get("job_types") or [])
        external_id = str(item.get("slug") or url or "")
    elif source == "jobicy":
        title = item.get("jobTitle")
        company = item.get("companyName")
        description = _text(item.get("jobDescription") or item.get("jobExcerpt"))
        tags = [str(t) for t in (item.get("jobIndustry") or [])] + [str(item.get("jobLevel") or "")]
        location = item.get("jobGeo") or "Remote"
        url = item.get("url")
        posted = item.get("pubDate")
        job_type = item.get("jobType") or ""
        external_id = str(item.get("id") or url or "")
    elif source == "remoteok":
        if not item.get("position"):
            return None
        title = item.get("position")
        company = item.get("company")
        description = _text(item.get("description"))
        tags = [str(t) for t in (item.get("tags") or [])]
        location = item.get("location") or "Remote"
        url = item.get("url")
        posted = item.get("date")
        job_type = "remote"
        external_id = str(item.get("id") or item.get("slug") or url or "")
    else:
        return None

    if not title or not url:
        return None
    tag_terms = {t.strip().lower() for t in tags if 2 < len(t.strip()) < 30 and " " not in t.strip()}
    skills = sorted(_terms_in(f"{title} {' '.join(tags)} {description[:1500]}") | tag_terms)
    remote = 1 if re.search(r"remote|worldwide|anywhere", f"{location} {job_type}", re.IGNORECASE) else 0
    risk_flag, risk_probability, risk_tokens = risk_of(title, description[:4000])
    return {
        "source": source,
        "external_id": str(external_id)[:120],
        "title": title[:200],
        "company": (company or "Unknown")[:120],
        "location": (location or "")[:120],
        "remote": int(remote),
        "job_type": str(job_type or "")[:60],
        "skills": skills[:20],
        "apply_url": str(url)[:500],
        "posted_at": _iso(posted),
        "description": description[:4000],
        "risk_flag": int(risk_flag),
        "scam_probability": float(risk_probability),
        "risk_tokens": [str(t) for t in risk_tokens],
    }


def fetch_source(source: str) -> tuple[list[dict], str | None]:
    """Return (jobs, error). An error is reported per source, never as an empty page."""
    try:
        if source == "remotive":
            resp = httpx.get("https://remotive.com/api/remote-jobs", params={"limit": 40}, timeout=TIMEOUT, headers={"User-Agent": USER_AGENT})
            payload = resp.json()
            items = payload.get("jobs") or []
        elif source == "arbeitnow":
            resp = httpx.get("https://www.arbeitnow.com/api/job-board-api", timeout=TIMEOUT, headers={"User-Agent": USER_AGENT})
            payload = resp.json()
            items = (payload.get("data") or [])[:40]
        elif source == "jobicy":
            resp = httpx.get("https://jobicy.com/api/v2/remote-jobs", params={"count": 40}, timeout=TIMEOUT, headers={"User-Agent": USER_AGENT})
            payload = resp.json()
            items = payload.get("jobs") or []
        elif source == "remoteok":
            resp = httpx.get("https://remoteok.com/api", timeout=TIMEOUT, headers={"User-Agent": USER_AGENT})
            payload = resp.json()
            items = (payload if isinstance(payload, list) else [])[:40]
        else:
            return [], "unknown source"
        if resp.status_code >= 300:
            return [], f"HTTP {resp.status_code}"
        out = [j for j in (_normalise(source, item) for item in items) if j]
        return out, None
    except Exception as exc:  # network, timeout, bad JSON
        return [], type(exc).__name__


def resume_profile(claims: list[dict], target_role: str) -> dict:
    """Skills she can actually defend, weighted by how well she can defend them."""
    weights: dict[str, float] = {}
    shaky: set[str] = set()
    for claim in claims:
        status = claim.get("defense_status")
        weight = 1.0 if status == "Strong" else 0.65 if status == "Shaky" else 0.4
        for term in _terms_in(claim.get("text") or ""):
            weights[term] = max(weights.get(term, 0), weight)
            if status in ("Shaky", "At Risk"):
                shaky.add(term)
    role_terms = _terms_in(target_role or "")
    return {"weights": weights, "shaky": shaky, "role_terms": role_terms}


def score_job(job: dict, profile: dict, target_role: str) -> dict:
    wanted = [s for s in job["skills"] if s and s not in JUNK_SKILLS]
    weights = profile["weights"]
    if not wanted:
        return {**job, "match": 0, "matched_skills": [], "missing_skills": [], "shaky_skills": [], "why": "This listing does not name the skills it needs, so it cannot be matched."}

    earned = 0.0
    total = 0.0
    matched, missing, shaky = [], [], []
    for skill in wanted:
        # Missing skills weigh the most, since they are what she would have to learn.
        weight = 1.0
        total += weight
        if skill in weights:
            earned += weight * weights[skill]
            matched.append(skill)
            if skill in profile["shaky"]:
                shaky.append(skill)
        else:
            missing.append(skill)

    base = earned / total if total else 0.0
    title_blob = f"{job['title']} {job.get('job_type','')}".lower()
    body_blob = f"{title_blob} {(job.get('description') or '')[:900].lower()}"

    keywords = role_keywords(target_role)
    role_hit = any(word in body_blob for word in keywords) if keywords else True
    bonus = 0.08 if any(word in title_blob for word in keywords) else 0.0
    if job.get("remote"):
        bonus += 0.02
    if STUDENT_OK_RE.search(job.get("title") or ""):
        bonus += 0.06

    # A listing that names one skill should not outrank one that names five and matches four.
    coverage = min(1.0, len(wanted) / 5)
    match = base * (0.65 + 0.35 * coverage) + bonus
    # A listing that never mentions her field is not a fit, however many tools overlap.
    if keywords and not role_hit:
        match *= 0.55
    match = max(0, min(97, round(match * 100)))

    if matched:
        why = f"Your resume already claims {len(matched)} of the {len(wanted)} skills this asks for."
    else:
        why = "None of the skills this asks for appear in your claims yet."
    if missing:
        why += f" Missing: {', '.join(missing[:4])}."
    if shaky:
        why += f" You would have to defend: {', '.join(shaky[:3])}."

    return {**job, "match": match, "matched_skills": matched[:10], "missing_skills": missing[:10], "shaky_skills": shaky[:10], "why": why}


JUNK_SKILLS = {
    "any", "other", "others", "all", "various", "etc", "full-time", "part-time", "remote", "hybrid",
    "on-site", "contract", "permanent", "internship", "junior", "senior", "team", "work", "job",
}


def role_keywords(target_role: str) -> list[str]:
    words = [w for w in re.split(r"[^a-zA-Z]+", (target_role or "").lower()) if len(w) >= 3]
    extra = []
    if re.search(r"\b(ai|ml)\b", (target_role or "").lower()):
        extra = ["machine learning", "deep learning", "ml", "ai", "data"]
    return list(dict.fromkeys(words + extra))


def student_friendly(job: dict) -> bool:
    title = job.get("title") or ""
    if SENIOR_RE.search(title) and not STUDENT_OK_RE.search(title):
        return False
    return True
