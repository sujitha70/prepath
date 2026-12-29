"""OTP email delivery: Resend API, else SMTP, else dev mode (logged, never sent)."""
import json
import logging
import smtplib
import ssl
from email.message import EmailMessage

import httpx

from svc import config

log = logging.getLogger("prepath.email")


def delivery_mode() -> str:
    if config.RESEND_API_KEY:
        return "resend"
    if config.SMTP_HOST and config.SMTP_USER:
        return "smtp"
    return "dev"


def send_email(to: str, subject: str, text: str) -> tuple[bool, str]:
    mode = delivery_mode()
    if mode == "resend":
        try:
            resp = httpx.post(
                "https://api.resend.com/emails",
                headers={"Authorization": f"Bearer {config.RESEND_API_KEY}"},
                json={"from": config.RESEND_FROM, "to": [to], "subject": subject, "text": text},
                timeout=20,
            )
            if resp.status_code < 300:
                return True, "sent via Resend"
            return False, f"Resend error {resp.status_code}: {resp.text[:200]}"
        except Exception as exc:  # pragma: no cover - network path
            return False, f"Resend request failed: {exc}"
    if mode == "smtp":
        try:
            msg = EmailMessage()
            msg["From"] = config.SMTP_FROM
            msg["To"] = to
            msg["Subject"] = subject
            msg.set_content(text)
            ctx = ssl.create_default_context()
            with smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=25) as server:
                server.starttls(context=ctx)
                server.login(config.SMTP_USER, config.SMTP_PASS)
                server.send_message(msg)
            return True, "sent via SMTP"
        except Exception as exc:  # pragma: no cover - network path
            return False, f"SMTP send failed: {exc}"
    log.warning("DEV MODE email to %s | %s | %s", to, subject, text.replace("\n", " "))
    return False, "dev-mode: no email provider configured"
