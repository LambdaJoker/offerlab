"""零幻觉课程自动发现与 B 站合集/收藏夹抓取：所有链接均来自真实公开接口并逐条验真。"""
import asyncio
import re
from urllib.parse import parse_qs, urlsplit

import httpx

from app.grill.gaps import tags_for_text

_UA = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
    "Referer": "https://www.bilibili.com/",
}
_BV_RE = re.compile(r"BV[0-9A-Za-z]{10}")


async def _verify_bvid(c: httpx.AsyncClient, bvid: str, fallback_query: str = "") -> dict | None:
    try:
        r = await c.get("https://api.bilibili.com/x/web-interface/view", params={"bvid": bvid})
        j = r.json()
    except (httpx.HTTPError, ValueError):
        return None
    if not isinstance(j, dict) or j.get("code") != 0:
        return None
    d = j.get("data") or {}
    pages = d.get("pages") or []
    secs = sum(p.get("duration") or 0 for p in pages) or d.get("duration") or 0
    views = (d.get("stat") or {}).get("view") or 0
    title = (d.get("title") or "").strip()
    desc = (d.get("desc") or "").strip()
    if not title:
        return None
    real_bvid = d.get("bvid") or bvid
    tags = tags_for_text(f"{title} {desc[:300]} {fallback_query}")
    return {
        "id": f"bv-{real_bvid}",
        "title": title[:120],
        "url": f"https://www.bilibili.com/video/{real_bvid}",
        "type": "video",
        "skill_tags": tags[:6],
        "quality_tier": "A" if views >= 100000 else "B",
        "est_hours": max(0.2, round(secs / 3600, 1)),
        "platform": "bilibili",
        "lang": "zh",
        "author": ((d.get("owner") or {}).get("name") or "")[:60],
        "episodes": len(pages),
        "views": views,
        "duration_sec": secs,
    }


async def _search_bilibili(query: str, max_items: int = 8) -> list[dict]:
    bvs: list[str] = []
    async with httpx.AsyncClient(timeout=14, trust_env=False, follow_redirects=True, headers=_UA) as sc:
        try:
            await sc.get("https://www.bilibili.com/")
        except httpx.HTTPError:
            pass
        try:
            r = await sc.get(
                "https://api.bilibili.com/x/web-interface/search/type",
                params={"search_type": "video", "keyword": query, "order": "totalrank", "page": 1, "page_size": 16},
            )
            j = r.json()
            for row in (j.get("data") or {}).get("result") or []:
                bv = (row.get("bvid") or "").strip()
                if bv and bv not in bvs:
                    bvs.append(bv)
        except (httpx.HTTPError, ValueError):
            pass
        if not bvs:
            try:
                rh = await sc.get("https://search.bilibili.com/video", params={"keyword": query})
                for bv in _BV_RE.findall(rh.text):
                    if bv not in bvs:
                        bvs.append(bv)
            except httpx.HTTPError:
                pass
    bvs = bvs[: min(12, max_items + 4)]
    sem = asyncio.Semaphore(4)
    # view 接口走无 Cookie 客户端，避免首页下发风控 Cookie 导致 412
    async with httpx.AsyncClient(timeout=14, trust_env=False, follow_redirects=True, headers=_UA) as vc:
        async def check(bv: str) -> dict | None:
            async with sem:
                item = await _verify_bvid(vc, bv, fallback_query=query)
            if not item:
                return None
            # 过滤掉纯几分钟短视频切片，保留正经教程或分P合集
            if item["duration_sec"] < 480 and item["episodes"] <= 1:
                return None
            return item

        verified = [x for x in await asyncio.gather(*[check(bv) for bv in bvs]) if x]
    verified.sort(key=lambda x: (0 if x["quality_tier"] == "A" else 1, -x["views"]))
    return verified[:max_items]


async def _search_github(query: str, max_items: int = 5) -> list[dict]:
    async with httpx.AsyncClient(timeout=12, trust_env=False, follow_redirects=True, headers=_UA) as c:
        try:
            r = await c.get(
                "https://api.github.com/search/repositories",
                params={"q": query, "sort": "stars", "order": "desc", "per_page": min(10, max_items + 3)},
                headers={"Accept": "application/vnd.github+json"},
            )
            r.raise_for_status()
            items = r.json().get("items") or []
        except (httpx.HTTPError, ValueError):
            return []
    out: list[dict] = []
    for repo in items:
        stars = int(repo.get("stargazers_count") or 0)
        if stars < 50:
            continue
        name = str(repo.get("full_name") or "").strip()
        desc = str(repo.get("description") or "").strip()
        url = str(repo.get("html_url") or "").strip()
        if not url.startswith("https://github.com/"):
            continue
        tags = tags_for_text(f"{name} {desc} {' '.join(repo.get('topics') or [])} {query}")
        out.append({
            "id": f"gh-{repo.get('id')}",
            "title": f"{name}：{desc[:80]}" if desc else name,
            "url": url,
            "type": "practice",
            "skill_tags": tags[:6],
            "quality_tier": "A" if stars >= 1000 else "B",
            "est_hours": 4.0,
            "platform": "github",
            "lang": "zh" if re.search(r"[\u4e00-\u9fff]", desc) else "en",
            "author": (repo.get("owner") or {}).get("login") or "",
            "episodes": 0,
            "views": stars,
            "stars": stars,
        })
        if len(out) >= max_items:
            break
    return out


async def discover_courses(
    query: str,
    existing_urls: set[str],
    *,
    include_bilibili: bool = True,
    include_github: bool = True,
    max_results: int = 8,
) -> dict:
    kw = (query or "").strip()[:80]
    if not kw:
        return {"query": "", "items": []}
    tasks = []
    if include_bilibili:
        tasks.append(_search_bilibili(kw, max_items=max_results))
    if include_github:
        tasks.append(_search_github(kw, max_items=max(3, max_results // 2)))
    groups = await asyncio.gather(*tasks, return_exceptions=True)
    merged: list[dict] = []
    for g in groups:
        if isinstance(g, list):
            merged.extend(g)
    for item in merged:
        item["in_library"] = item["url"] in existing_urls
    return {"query": kw, "items": merged}


async def inspect_bili_collection(raw_url: str, existing_urls: set[str]) -> dict:
    """解析 B 站公开收藏夹（fid=）、合集列表（/lists/<sid>）或合集视频（BV），返回已验真课程清单。"""
    url = (raw_url or "").strip()
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    if not (host.endswith("bilibili.com") or host == "b23.tv"):
        return {"ok": False, "reason": "仅支持 B 站公开收藏夹（含 fid 参数）、合集（/lists/）或合集视频链接", "items": []}
    qs = parse_qs(parts.query)
    fid = (qs.get("fid") or qs.get("media_id") or [""])[0].strip()

    # 无 Cookie 访问 API，避免首页 Cookie 引发 view 接口 412
    async with httpx.AsyncClient(timeout=14, trust_env=False, follow_redirects=True, headers=_UA) as c:
        if host == "b23.tv":
            try:
                r_head = await c.get(url)
                url = str(r_head.url)
                parts = urlsplit(url)
                qs = parse_qs(parts.query)
                fid = fid or (qs.get("fid") or qs.get("media_id") or [""])[0].strip()
            except httpx.HTTPError:
                return {"ok": False, "reason": "短链展开失败，请粘贴完整链接", "items": []}

        cand_bvs: list[str] = []
        source_title = ""
        season_m = re.search(r"/(\d+)/lists/(\d+)", parts.path)
        sid = season_m.group(2) if season_m else (qs.get("sid") or [""])[0].strip()
        mid = season_m.group(1) if season_m else (re.search(r"/(\d+)(?:/|$)", parts.path).group(1) if re.search(r"/(\d+)(?:/|$)", parts.path) else "1")

        if fid and fid.isdigit():
            try:
                r = await c.get(
                    "https://api.bilibili.com/x/v3/fav/resource/list",
                    params={"media_id": fid, "pn": 1, "ps": 20, "platform": "web"},
                )
                j = r.json()
                if j.get("code") != 0:
                    return {"ok": False, "reason": f"无法读取该收藏夹（{j.get('message') or '可能未设为公开'}）", "items": []}
                data = j.get("data") or {}
                source_title = ((data.get("info") or {}).get("title") or "").strip()
                for m in data.get("medias") or []:
                    bv = (m.get("bvid") or "").strip()
                    if bv and bv not in cand_bvs:
                        cand_bvs.append(bv)
            except (httpx.HTTPError, ValueError):
                return {"ok": False, "reason": "读取 B 站收藏夹接口失败", "items": []}
        elif sid and sid.isdigit():
            try:
                r = await c.get(
                    "https://api.bilibili.com/x/polymer/web-space/seasons_archives_list",
                    params={"mid": mid, "season_id": sid, "page_num": 1, "page_size": 20},
                )
                j = r.json()
                data = (j.get("data") or {}) if j.get("code") == 0 else {}
                source_title = ((data.get("meta") or {}).get("name") or "").strip()
                for arc in data.get("archives") or []:
                    bv = (arc.get("bvid") or "").strip()
                    if bv and bv not in cand_bvs:
                        cand_bvs.append(bv)
            except (httpx.HTTPError, ValueError):
                return {"ok": False, "reason": "读取 B 站合集列表失败", "items": []}
        else:
            bv_m = _BV_RE.search(parts.path)
            if not bv_m:
                return {"ok": False, "reason": "链接中未找到 fid 收藏夹参数、合集 ID 或 BV 号", "items": []}
            try:
                r = await c.get("https://api.bilibili.com/x/web-interface/view", params={"bvid": bv_m.group(0)})
                j = r.json()
                d = (j.get("data") or {}) if j.get("code") == 0 else {}
                season = d.get("ugc_season") or {}
                source_title = (season.get("title") or d.get("title") or "").strip()
                for sec in season.get("sections") or []:
                    for ep in sec.get("episodes") or []:
                        bv = (ep.get("bvid") or "").strip()
                        if bv and bv not in cand_bvs:
                            cand_bvs.append(bv)
                if not cand_bvs and d.get("bvid"):
                    cand_bvs.append(d["bvid"])
            except (httpx.HTTPError, ValueError):
                return {"ok": False, "reason": "读取 B 站合集信息失败", "items": []}

        if not cand_bvs:
            return {"ok": False, "reason": "未在该链接下发现可用视频条目", "items": []}
        sem = asyncio.Semaphore(4)

        async def check(bv: str) -> dict | None:
            async with sem:
                return await _verify_bvid(c, bv)

        items = [x for x in await asyncio.gather(*[check(bv) for bv in cand_bvs[:20]]) if x]
        for item in items:
            item["duplicate"] = item["url"] in existing_urls
        return {"ok": True, "collection_title": source_title, "items": items}
