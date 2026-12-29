"""Build the updated resume PDF from the parsed resume + accepted suggestions."""
import io

from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.lib import colors
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer


def _escape(text: str) -> str:
    return (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
    )


def build_resume_pdf(sections: list[dict], accepted: dict[str, str], title: str = "Resume") -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=LETTER,
        leftMargin=0.75 * inch,
        rightMargin=0.75 * inch,
        topMargin=0.7 * inch,
        bottomMargin=0.7 * inch,
        title=title,
    )
    base = getSampleStyleSheet()
    body = ParagraphStyle("body", parent=base["BodyText"], fontSize=10, leading=14, spaceAfter=2)
    heading = ParagraphStyle(
        "heading",
        parent=base["BodyText"],
        fontSize=11,
        leading=14,
        spaceBefore=10,
        spaceAfter=4,
        textColor=colors.HexColor("#111827"),
        fontName="Helvetica-Bold",
    )
    story = []
    for section in sections:
        if section["section"] == "header":
            for line in section["lines"]:
                story.append(Paragraph(_escape(line["text"]), body))
            continue
        story.append(Paragraph(_escape(section["heading"] or section["section"].upper()), heading))
        for line in section["lines"]:
            text = accepted.get(line["text"], line["text"])
            prefix = "&bull;&nbsp; " if line["bullet"] else ""
            story.append(Paragraph(prefix + _escape(text), body))
    doc.build(story)
    return buf.getvalue()
