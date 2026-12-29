"""Resume text extraction, PII redaction and light section parsing.

These are deterministic pre-processing steps that run before any model call,
exactly as the spec's pipeline describes (Redact PII -> Extract Claims -> Score).
"""
import io
import re

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
PHONE_RE = re.compile(
    r"(?<!\d)(?:\+?\d{1,3}[\s\-]?)?(?:\(?\d{3,5}\)?[\s\-]?)\d{3}[\s\-]?\d{3,4}(?!\d)"
    r"|(?<!\d)(?:\+91[\s\-]?)?[6-9]\d{4}[\s\-]?\d{5}(?!\d)"
)

SECTION_ALIASES = {
    "summary": ["summary", "objective", "profile", "about"],
    "education": ["education", "academics", "academic details"],
    "skills": ["skills", "technical skills", "technologies", "tech stack", "skill set"],
    "experience": ["experience", "work experience", "internship", "internships", "employment"],
    "projects": ["projects", "academic projects", "personal projects", "key projects"],
    "certifications": ["certifications", "certificates", "licenses"],
    "achievements": ["achievements", "awards", "honors", "accomplishments"],
    "activities": ["activities", "leadership", "volunteer", "extra curricular", "extracurricular"],
}

BULLET_PREFIX = re.compile(r"^\s*(?:[•●○◦▪▫\-–*·]|\d+[.)])\s*")


def extract_text(data: bytes, filename: str) -> str:
    name = (filename or "").lower()
    if name.endswith(".pdf"):
        import pdfplumber

        chunks = []
        with pdfplumber.open(io.BytesIO(data)) as pdf:
            for page in pdf.pages:
                chunks.append(page.extract_text() or "")
        text = "\n".join(chunks)
    elif name.endswith(".docx"):
        import docx

        doc = docx.Document(io.BytesIO(data))
        parts = [p.text for p in doc.paragraphs]
        for table in doc.tables:
            for row in table.rows:
                cells = [c.text.strip() for c in row.cells if c.text.strip()]
                if cells:
                    parts.append(" | ".join(cells))
        text = "\n".join(parts)
    else:
        raise ValueError("Only PDF and DOCX files are supported.")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def redact_pii(text: str) -> tuple[str, dict]:
    emails = EMAIL_RE.findall(text)
    phones = PHONE_RE.findall(text)
    redacted = EMAIL_RE.sub("[EMAIL]", text)
    redacted = PHONE_RE.sub("[PHONE]", redacted)
    return redacted, {"emails": len(emails), "phones": len(phones)}


def _heading_key(line: str) -> str | None:
    raw = line.strip().strip(":").lower()
    if not raw or len(raw) > 40:
        return None
    cleaned = re.sub(r"[^a-z ]", "", raw).strip()
    for key, aliases in SECTION_ALIASES.items():
        if cleaned in aliases:
            return key
    return None


def parse_sections(text: str) -> list[dict]:
    """Return [{section, heading, lines: [{text, bullet}]}] preserving resume order."""
    sections: list[dict] = [{"section": "header", "heading": "", "lines": []}]
    for raw_line in text.split("\n"):
        line = raw_line.strip()
        if not line:
            continue
        key = _heading_key(line)
        if key:
            sections.append({"section": key, "heading": line, "lines": []})
            continue
        bullet = bool(BULLET_PREFIX.match(raw_line))
        body = BULLET_PREFIX.sub("", line).strip()
        if body:
            sections[-1]["lines"].append({"text": body, "bullet": bullet})
    return [s for s in sections if s["lines"] or s["section"] != "header"]


def flatten_lines(sections: list[dict]) -> list[dict]:
    out = []
    for s in sections:
        for line in s["lines"]:
            out.append({"section": s["section"], "text": line["text"], "bullet": line["bullet"]})
    return out


def guess_identity(sections: list[dict]) -> dict:
    header = next((s for s in sections if s["section"] == "header"), None)
    name = ""
    if header and header["lines"]:
        first = header["lines"][0]["text"]
        if len(first) <= 60 and not EMAIL_RE.search(first) and "@" not in first:
            name = first
    return {"name": name}
