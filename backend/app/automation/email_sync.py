"""邮箱 IMAP 只读同步：拉取近 N 天招聘通知与 .ics 日程，绝不修改或删除邮件，授权码仅留本机。"""
import asyncio
from datetime import datetime, timedelta, timezone
import email
from email.header import decode_header
from email.utils import parsedate_to_datetime
import html
import imaplib
import re

from app.automation.track_parser import parse_notices

IMAP_PRESETS = {
    "qq": {"label": "QQ 邮箱", "host": "imap.qq.com", "port": 993, "ssl": True, "hint": "需在 QQ 邮箱「设置 → 账号 → POP3/IMAP」生成 16 位授权码"},
    "163": {"label": "163 邮箱", "host": "imap.163.com", "port": 993, "ssl": True, "hint": "需在 163 邮箱「设置 → POP3/SMTP/IMAP」开启并生成授权密码"},
    "126": {"label": "126 邮箱", "host": "imap.126.com", "port": 993, "ssl": True, "hint": "需开启 IMAP 服务并使用客户端授权密码"},
    "gmail": {"label": "Gmail", "host": "imap.gmail.com", "port": 993, "ssl": True, "hint": "需启用两步验证并生成 Google App Password"},
    "outlook": {"label": "Outlook", "host": "outlook.office365.com", "port": 993, "ssl": True, "hint": "建议使用专用应用密码或启用 IMAP 访问"},
    "exmail": {"label": "腾讯企业邮", "host": "imap.exmail.qq.com", "port": 993, "ssl": True, "hint": "使用企业邮箱账号与客户端专用密码"},
}

_RECRUIT_KW = (
    "面试", "笔试", "测评", "offer", "录用", "意向", "感谢信", "招聘", "校招", "社招",
    "实习", "约面", "简历", "初筛", "hr", "interview", "assessment", "career", "talent",
)


def default_imap_config() -> dict:
    return {
        "preset": "qq",
        "host": "imap.qq.com",
        "port": 993,
        "ssl": True,
        "username": "",
        "password": "",
        "folder": "INBOX",
        "days": 14,
        "last_sync_at": None,
        "last_error": "",
    }


def mask_imap_config(cfg: dict) -> dict:
    base = {**default_imap_config(), **(cfg or {})}
    pwd = base.pop("password", "") or ""
    return {**base, "has_password": bool(pwd), "presets": IMAP_PRESETS}


def _decode_mime(raw: str | None) -> str:
    if not raw:
        return ""
    out: list[str] = []
    for part, enc in decode_header(raw):
        if isinstance(part, bytes):
            for codec in (enc, "utf-8", "gb18030", "latin-1"):
                if not codec:
                    continue
                try:
                    out.append(part.decode(codec, errors="replace"))
                    break
                except LookupError:
                    continue
        else:
            out.append(str(part))
    return "".join(out).strip()


def _strip_html(raw: str) -> str:
    t = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", raw or "", flags=re.S | re.I)
    t = re.sub(r"<br\s*/?>|</p>|</div>|</li>|</tr>", "\n", t, flags=re.I)
    t = re.sub(r"<[^>]+>", " ", t)
    return re.sub(r"[ \t]+", " ", html.unescape(t)).strip()


def _extract_email_parts(msg: email.message.Message) -> tuple[str, str]:
    plain: list[str] = []
    html_parts: list[str] = []
    ics_parts: list[str] = []
    parts = msg.walk() if msg.is_multipart() else [msg]
    for part in parts:
        ctype = (part.get_content_type() or "").lower()
        disp = (part.get("Content-Disposition") or "").lower()
        if "attachment" in disp and "calendar" not in ctype:
            continue
        payload = part.get_payload(decode=True)
        if not isinstance(payload, bytes):
            continue
        charset = part.get_content_charset() or "utf-8"
        try:
            text = payload.decode(charset, errors="replace")
        except LookupError:
            text = payload.decode("utf-8", errors="replace")
        if ctype == "text/calendar":
            ics_parts.append(text[:1500])
        elif ctype == "text/plain":
            plain.append(text)
        elif ctype == "text/html":
            html_parts.append(text)
    body = "\n".join(plain).strip() or _strip_html("\n".join(html_parts))
    ics = "\n".join(ics_parts)
    return body[:5000], ics[:1500]


def _connect_imap(cfg: dict):
    host = (cfg.get("host") or "").strip()
    port = int(cfg.get("port") or 993)
    user = (cfg.get("username") or "").strip()
    pwd = cfg.get("password") or ""
    if not host or not user or not pwd:
        raise ValueError("请先填写 IMAP 服务器、邮箱账号与授权码")
    client = imaplib.IMAP4_SSL(host, port, timeout=12) if cfg.get("ssl", True) else imaplib.IMAP4(host, port, timeout=12)
    try:
        client.login(user, pwd)
        # 网易等部分邮箱要求声明 IMAP ID，失败也不中断流程
        if hasattr(client, "xatom") and ("163.com" in host or "126.com" in host):
            try:
                client.xatom("ID", '("name" "OfferLab" "version" "1.0")')
            except imaplib.IMAP4.error:
                pass
        status, data = client.select(cfg.get("folder") or "INBOX", readonly=True)
        if status != "OK":
            raise ValueError("无法只读打开收件箱文件夹")
        total = int(data[0]) if data and data[0] else 0
        return client, total
    except Exception:
        try:
            client.logout()
        except Exception:
            pass
        raise


def _test_sync(cfg: dict) -> dict:
    client, total = _connect_imap(cfg)
    try:
        return {"ok": True, "messages": total, "message": f"只读连接成功，收件箱共 {total} 封邮件"}
    finally:
        try:
            client.close()
            client.logout()
        except Exception:
            pass


def _fetch_sync(cfg: dict, existing_tracks: list[dict], days_override: int | None = None) -> dict:
    days = max(1, min(60, int(days_override or cfg.get("days") or 14)))
    since_str = (datetime.now(timezone.utc) - timedelta(days=days)).strftime("%d-%b-%Y")
    client, total = _connect_imap(cfg)
    scanned = 0
    suggestions: list[dict] = []
    try:
        typ, data = client.uid("search", None, f'(SINCE "{since_str}")')
        uids = (data[0] or b"").split() if typ == "OK" and data else []
        recent_uids = uids[-60:]
        scanned = len(recent_uids)
        for uid_b in reversed(recent_uids):
            uid = uid_b.decode("ascii", errors="ignore")
            ftyp, msg_data = client.uid("fetch", uid_b, "(BODY.PEEK[])")
            if ftyp != "OK" or not msg_data:
                continue
            raw_bytes = next((item[1] for item in msg_data if isinstance(item, tuple) and len(item) >= 2), None)
            if not raw_bytes:
                continue
            msg = email.message_from_bytes(raw_bytes)
            subject = _decode_mime(msg.get("Subject"))
            sender = _decode_mime(msg.get("From"))
            body, ics = _extract_email_parts(msg)
            blob = f"{subject} {sender} {body[:1200]}".lower()
            if not any(k in blob for k in _RECRUIT_KW):
                continue
            dt_iso = ""
            if msg.get("Date"):
                try:
                    dt = parsedate_to_datetime(msg["Date"])
                    if dt:
                        dt_iso = (dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).isoformat()
                except (TypeError, ValueError):
                    dt_iso = ""
            parsed = parse_notices(
                f"{body}\n{ics}",
                subject=subject,
                sender=sender,
                received_at=dt_iso,
                default_channel="邮箱同步",
                existing_tracks=existing_tracks,
            )
            for item in parsed:
                if not item.get("company") and not item.get("matched_track_id"):
                    continue
                suggestions.append({
                    **item,
                    "uid": uid,
                    "subject": subject[:80],
                    "sender": sender[:80],
                    "received_at": dt_iso,
                })
        return {"ok": True, "inbox_total": total, "scanned": scanned, "suggestions": suggestions[:40]}
    finally:
        try:
            client.close()
            client.logout()
        except Exception:
            pass


async def test_imap_connection(cfg: dict) -> dict:
    return await asyncio.to_thread(_test_sync, cfg)


async def fetch_recruitment_notices(cfg: dict, existing_tracks: list[dict], days: int | None = None) -> dict:
    return await asyncio.to_thread(_fetch_sync, cfg, existing_tracks, days)
