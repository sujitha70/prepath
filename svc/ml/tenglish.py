"""Tenglish answers: Telugu-English code-mixed text, converted to professional
English before scoring.

Spec F18. The original answer is never thrown away: it is stored next to the
converted one and shown in the report, so the candidate can always see exactly
what she said. Conversion uses the same hosted-LLM router as the rest of the
app. The offline engine cannot translate, so it returns the answer unchanged and
flags it as not converted instead of pretending it understood the Telugu.
"""
import re

TELUGU_SCRIPT = re.compile(r"[\u0C00-\u0C7F]")

# Romanised Telugu words that almost never appear in English technical writing.
# Two or more of these (or any Telugu script) marks an answer as code-mixed.
ROMAN_MARKERS = {
    "nenu", "naanu", "naku", "naaku", "nuvvu", "meeru", "vadu", "valla", "vaadu",
    "chesanu", "chesa", "chestunna", "chestunnanu", "cheyyali", "cheyali", "chey",
    "chesukuni", "cheskunna", "chestam", "chesaru", "chepthanu", "cheptha",
    "avuthundi", "avutundi", "ayyindi", "ayipoyindi", "ayindi", "avvala", "avvali",
    "undi", "unnayi", "unnadu", "ledu", "ledhu", "kavali", "kaavali", "kuda", "kooda",
    "chala", "chaala", "baga", "bagundi", "baagundi", "konchem", "matrame", "matram",
    "gurinchi", "gurunchi", "tarvata", "tharuvata", "modata", "modati", "kani", "kaani",
    "ante", "kada", "kadha", "ela", "elaa", "enti", "enduku", "ekkada", "epudu",
    "ippudu", "appudu", "akkada", "ikkada", "pettanu", "pettam", "teesukunna",
    "vadutunnanu", "vadutunnam", "rasanu", "chusanu", "cheppanu", "nerchukuntunna",
}

_WORD = re.compile(r"[A-Za-z]+")


def detected(text: str) -> bool:
    """True when the answer looks code-mixed rather than plain English."""
    if not text:
        return False
    if TELUGU_SCRIPT.search(text):
        return True
    words = {w.lower() for w in _WORD.findall(text)}
    return len(words & ROMAN_MARKERS) >= 2


def should_convert(text: str, force: bool = False) -> bool:
    return bool(force or detected(text))


def normalize(text: str) -> tuple[str, str, bool]:
    """Return (english_text, engine, degraded).

    degraded=True means the answer was left as written because no translation
    was possible; the caller records that honestly instead of scoring a silent
    machine paraphrase.
    """
    from svc.ml import fallback, llm

    cleaned = (text or "").strip()
    if not cleaned:
        return cleaned, fallback.MODEL_FALLBACK, True
    if not llm.available():
        return cleaned, fallback.MODEL_FALLBACK, True
    english, engine, degraded = llm.normalize_tenglish(cleaned)
    if degraded or not english:
        return cleaned, engine or fallback.MODEL_FALLBACK, True
    return english, engine, False
