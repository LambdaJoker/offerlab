"""JD 自动巡检调度、单条公开 URL 抓取（含 SSRF 校验）与简历匹配初筛评分。"""
import asyncio
from datetime import datetime, timezone
import html
import ipaddress
import json
import logging
import re
from urllib.parse import urljoin, urlsplit

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.crawl import UA, crawl
from app.models import AppConfig, JdPool

log = logging.getLogger("offerlab.jd_scheduler")

SCHEDULE_KEY = "jd_schedule"
ALLOWED_INTERVALS = (6, 12, 24)
_ANTIBOT_SIGNALS = (
    "安全验证", "人机验证", "滑块", "请登录", "扫码登录", "captcha",
    "code\":37", "环境异常", "access denied", "cloudflare",
)


def default_jd_schedule() -> dict:
    return {
        "enabled": False,
        "interval_hours": 12,
        "query": "ai llm agent",
        "sources": ["tencent", "alibaba", "netease", "shixiseng", "v2ex"],
        "last_run_at": None,
        "last_added": 0,
        "last_updated": 0,
        "last_error": "",
    }


def resume_skill_tokens(resume_json: dict | None) -> list[str]:
    if not resume_json:
        return []
    tokens: list[str] = []
    for s in resume_json.get("skills") or []:
        name = str(s.get("name") or "").strip().lower()
        if name:
            tokens.append(name)
        for part in re.split(r"[/、,，\s]+", name):
            if len(part) >= 2:
                tokens.append(part)
    for p in resume_json.get("projects") or []:
        for st in p.get("stack") or []:
            st_s = str(st).strip().lower()
            if len(st_s) >= 2:
                tokens.append(st_s)
    return list(dict.fromkeys(tokens))


def score_pool_job(job: JdPool, tokens: list[str]) -> tuple[int, list[str]]:
    if not tokens:
        return 0, []
    tags_low = {str(t).lower() for t in (job.tags or [])}
    hay = f"{job.title} {' '.join(tags_low)} {(job.raw_text or '')[:1500]}".lower()
    matched = [tok for tok in tokens if tok in tags_low or tok in hay]
    # 去重短词覆盖，避免重复加分
    uniq: list[str] = []
    for m in matched:
        if m not in uniq:
            uniq.append(m)
    base_denom = max(3, min(8, len(job.tags or []) or 5))
    score = min(100, round(len(uniq) * 100 / base_denom))
    return score, uniq[:6]


_BLOCKED_NETS = (
    ipaddress.ip_network("0.0.0.0/8"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("169.254.0.0/16"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fe80::/10"),
    ipaddress.ip_network("fc00::/7"),
    ipaddress.ip_network("::/128"),
)


def validate_public_url(raw_url: str) -> str:
    url = (raw_url or "").strip()
    parts = urlsplit(url)
    if parts.scheme.lower() not in ("http", "https") or not parts.hostname:
        raise ValueError("请输入以 http:// 或 https:// 开头的有效岗位链接")
    host = parts.hostname.lower().strip("[]")
    if host in ("localhost", "localhost.localdomain") or host.endswith((".local", ".internal")):
        raise ValueError("出于安全限制，不允许抓取本地或内网地址")
    # 仅拦截显式写的内网/环回/云元数据 IP 字面量，避免误伤本机 VPN/TUN 虚 IP 映射的公网域名
    try:
        ip_obj = ipaddress.ip_address(host)
    except ValueError:
        return url
    if (
        ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_unspecified
        or any(ip_obj in net for net in _BLOCKED_NETS)
    ):
        raise ValueError("出于安全限制，不允许抓取内网或保留 IP 地址")
    return url


def _clean_html(raw: str) -> str:
    t = re.sub(r"<(script|style|noscript|svg)[^>]*>.*?</\1>", " ", raw or "", flags=re.S | re.I)
    t = re.sub(r"<br\s*/?>|</p>|</div>|</li>|</h[1-6]>", "\n", t, flags=re.I)
    t = re.sub(r"<[^>]+>", " ", t)
    t = html.unescape(t)
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in t.splitlines()]
    return "\n".join(ln for ln in lines if ln)


def _extract_json_ld_job(page: str) -> dict | None:
    for m in re.finditer(r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>([\s\S]*?)</script>', page, flags=re.I):
        try:
            data = json.loads(html.unescape(m.group(1).strip()))
        except ValueError:
            continue
        items = data if isinstance(data, list) else [data]
        for obj in items:
            if isinstance(obj, dict) and obj.get("@type") == "JobPosting":
                org = obj.get("hiringOrganization")
                company = org.get("name", "") if isinstance(org, dict) else ""
                loc_obj = obj.get("jobLocation")
                loc = ""
                if isinstance(loc_obj, dict):
                    addr = loc_obj.get("address")
                    if isinstance(addr, dict):
                        loc = addr.get("addressLocality") or addr.get("addressRegion") or ""
                return {
                    "title": str(obj.get("title") or "").strip(),
                    "company": str(company or "").strip(),
                    "location": str(loc or "").strip(),
                    "raw_text": _clean_html(str(obj.get("description") or "")),
                }
    return None


async def fetch_jd_from_url(raw_url: str) -> dict:
    url = validate_public_url(raw_url)
    async with httpx.AsyncClient(timeout=14, trust_env=False, follow_redirects=False, headers=UA) as c:
        current = url
        resp = None
        for _ in range(4):
            validate_public_url(current)
            resp = await c.get(current)
            if resp.is_redirect and resp.headers.get("location"):
                current = urljoin(current, resp.headers["location"])
                continue
            break
    if resp is None:
        return {"ok": False, "reason": "请求未返回响应", "url": url}
    if resp.status_code in (401, 403, 405, 429):
        return {
            "ok": False,
            "reason": f"目标站点返回 HTTP {resp.status_code}（需登录或反爬风控）",
            "hint": "可用下方「网页采集小书签」在自己已登录页面一键采入，或复制 JD 正文直接粘贴解析。",
            "url": str(resp.url),
        }
    if resp.status_code >= 400:
        return {"ok": False, "reason": f"目标站点返回 HTTP {resp.status_code}", "url": str(resp.url)}
    page = resp.text or ""
    low = page.lower()
    if any(sig in low for sig in _ANTIBOT_SIGNALS) and len(_clean_html(page)) < 800:
        return {
            "ok": False,
            "reason": "检测到目标页面需要登录或人机验证",
            "hint": "可在自己浏览器登录后使用「网页采集小书签」或直接复制 JD 正文粘贴导入。",
            "url": str(resp.url),
        }
    ld = _extract_json_ld_job(page)
    if ld and len(ld.get("raw_text") or "") >= 60:
        return {"ok": True, "url": str(resp.url), **ld}
    title_m = re.search(r"<title[^>]*>([\s\S]*?)</title>", page, flags=re.I)
    title = html.unescape(re.sub(r"\s+", " ", title_m.group(1))).strip() if title_m else ""
    h1_m = re.search(r"<h1[^>]*>([\s\S]*?)</h1>", page, flags=re.I)
    h1 = _clean_html(h1_m.group(1)) if h1_m else ""
    body_block = ""
    for pat in (
        r'class="[^"]*(?:job_detail|job-detail|job-sec|position-detail|duty|description)[^"]*"[^>]*>([\s\S]*?)</(?:div|section)>',
        r"<main[^>]*>([\s\S]*?)</main>",
        r"<article[^>]*>([\s\S]*?)</article>",
    ):
        bm = re.search(pat, page, flags=re.I)
        if bm:
            cand = _clean_html(bm.group(1))
            if len(cand) >= 80:
                body_block = cand
                break
    cleaned = body_block or _clean_html(page)
    if len(cleaned) < 120:
        return {
            "ok": False,
            "reason": "页面为纯前端动态渲染（SPA 壳页），匿名抓不到完整正文",
            "hint": "请在浏览器打开该页面后使用「网页采集小书签」一键采入，或直接粘贴正文。",
            "url": str(resp.url),
        }
    return {
        "ok": True,
        "url": str(resp.url),
        "title": (h1 or title)[:120],
        "company": "",
        "location": "",
        "raw_text": f"来源: {resp.url}\n\n{cleaned[:5500]}",
    }


async def crawl_and_store(db: AsyncSession, query: str, sources: list[str]) -> dict:
    from app.api.profiles import new_id

    rows, statuses = await crawl(query, sources)
    existing = {r.source_url: r for r in (await db.scalars(select(JdPool))).all()}
    added = updated = 0
    for row in rows:
        old = existing.get(row["source_url"])
        if old is None:
            db.add(JdPool(id=new_id("jp"), **row))
            added += 1
        else:
            old.tags = row["tags"]
            old.salary = row["salary"] or old.salary
            old.location = row["location"] or old.location
            old.raw_text = row["raw_text"] or old.raw_text
            old.fetched_at = datetime.now(timezone.utc)
            updated += 1
    await db.commit()
    total = len((await db.scalars(select(JdPool.id))).all())
    return {"added": added, "updated": updated, "total": total, "statuses": statuses}


async def get_jd_schedule(db: AsyncSession) -> dict:
    row = await db.get(AppConfig, SCHEDULE_KEY)
    return {**default_jd_schedule(), **(row.value_json if row else {})}


async def save_jd_schedule(db: AsyncSession, patch: dict) -> dict:
    cur = await get_jd_schedule(db)
    merged = {**cur, **patch}
    if merged["interval_hours"] not in ALLOWED_INTERVALS:
        merged["interval_hours"] = 12
    merged["query"] = str(merged.get("query") or "ai llm agent")[:120]
    row = await db.get(AppConfig, SCHEDULE_KEY)
    if row is None:
        row = AppConfig(key=SCHEDULE_KEY, value_json=merged)
        db.add(row)
    else:
        row.value_json = merged
    await db.commit()
    return merged


async def jd_scheduler_loop(session_factory) -> None:
    """后台定时巡检协程：每分钟检查是否到达 interval_hours，自动补充抓取池。"""
    while True:
        try:
            await asyncio.sleep(60)
            async with session_factory() as db:
                cfg = await get_jd_schedule(db)
                if not cfg.get("enabled"):
                    continue
                last = cfg.get("last_run_at")
                due = True
                if last:
                    try:
                        last_dt = datetime.fromisoformat(last.replace("Z", "+00:00"))
                        elapsed = (datetime.now(timezone.utc) - last_dt).total_seconds()
                        due = elapsed >= int(cfg.get("interval_hours") or 12) * 3600
                    except ValueError:
                        due = True
                if not due:
                    continue
                res = await crawl_and_store(db, cfg.get("query") or "ai", cfg.get("sources") or [])
                await save_jd_schedule(db, {
                    "last_run_at": datetime.now(timezone.utc).isoformat(),
                    "last_added": res["added"],
                    "last_updated": res["updated"],
                    "last_error": "",
                })
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001
            log.warning("jd_scheduler tick failed: %s", e)
            try:
                async with session_factory() as db:
                    await save_jd_schedule(db, {
                        "last_run_at": datetime.now(timezone.utc).isoformat(),
                        "last_error": str(e)[:160],
                    })
            except Exception:  # noqa: BLE001
                pass
