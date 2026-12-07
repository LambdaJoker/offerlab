"""全网 JD 抓取：只走各站官方公开接口。
国内：腾讯招聘 / 网易招聘 / 阿里招聘 / 实习僧（SSR + 字体反爬解码）。
字节 / 美团 / 京东 / 百度 / 华为 / 小米 / 拼多多 / 快手 / 滴滴 / Boss直聘 / 智联 / 前程无忧 / 猎聘 / 拉勾
匿名被风控或需登录（原因逐站实测），见 BLOCKED，由雷达页"粘贴 JD"导入。
每源独立超时与错误隔离：一源挂掉不影响其余源。"""
import asyncio
import html
import io
import re
from datetime import datetime, timezone

import httpx

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                    "(KHTML, like Gecko) Chrome/126.0 Safari/537.36",
      "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8"}

SOURCES = {
    "tencent": {"label": "腾讯招聘", "home": "https://careers.tencent.com", "region": "cn"},
    "alibaba": {"label": "阿里招聘", "home": "https://talent.alibaba.com", "region": "cn"},
    "netease": {"label": "网易招聘", "home": "https://hr.163.com", "region": "cn"},
    "shixiseng": {"label": "实习僧", "home": "https://www.shixiseng.com", "region": "cn"},
    "v2ex": {"label": "V2EX 酷工作", "home": "https://www.v2ex.com/go/jobs", "region": "cn"},
    "remotive": {"label": "Remotive", "home": "https://remotive.com", "region": "global"},
    "remoteok": {"label": "Remote OK", "home": "https://remoteok.com", "region": "global"},
    "jobicy": {"label": "Jobicy", "home": "https://jobicy.com", "region": "global"},
    "hn": {"label": "HN Who is hiring", "home": "https://news.ycombinator.com/submitted?id=whoishiring", "region": "global"},
}

# 实测匿名不可抓的国内站：诚实展示原因，引导粘贴导入，不伪造数据。
BLOCKED = {
    "bytedance": {"label": "字节跳动", "home": "https://jobs.bytedance.com", "reason": "网关拒绝匿名接口请求（HTTP 405）"},
    "meituan": {"label": "美团招聘", "home": "https://zhaopin.meituan.com", "reason": "岗位接口返回未授权（401）"},
    "jd": {"label": "京东招聘", "home": "https://zhaopin.jd.com", "reason": "接口返回 NotLogin，需登录"},
    "baidu": {"label": "百度招聘", "home": "https://talent.baidu.com", "reason": "接口需登录鉴权，匿名无数据"},
    "huawei": {"label": "华为招聘", "home": "https://career.huawei.com", "reason": "门户搜索页匿名返回 404（接口改版），无公开数据"},
    "xiaomi": {"label": "小米招聘", "home": "https://hr.xiaomi.com", "reason": "匿名仅返回 SPA 壳页，岗位列表走登录态接口"},
    "pdd": {"label": "拼多多招聘", "home": "https://jobs.pinduoduo.com", "reason": "jobs 域名匿名 302 跳集团首页，无公开列表接口"},
    "kuaishou": {"label": "快手招聘", "home": "https://zhaopin.kuaishou.com", "reason": "匿名跳转 .cn 壳页（约 2KB），列表需登录态"},
    "didi": {"label": "滴滴招聘", "home": "https://talent.didiglobal.com", "reason": "匿名仅返回 SPA 壳页，岗位列表需登录态"},
    "zhipin": {"label": "Boss直聘", "home": "https://www.zhipin.com", "reason": "风控拦截（环境异常 code 37），需浏览器登录态"},
    "zhaopin": {"label": "智联招聘", "home": "https://www.zhaopin.com", "reason": "搜索接口需登录 Cookie，匿名返回空结果"},
    "51job": {"label": "前程无忧", "home": "https://www.51job.com", "reason": "搜索页匿名仅返回前端壳，列表接口需登录/风控"},
    "liepin": {"label": "猎聘", "home": "https://www.liepin.com", "reason": "匿名搜索页只给登录引导，不返回岗位数据"},
    "lagou": {"label": "拉勾招聘", "home": "https://www.lagou.com", "reason": "返回滑块风控验证页（captcha / waf）"},
}

_SKILL_KEYS = ["rag", "llm", "agent", "langchain", "fastapi", "django", "flask", "react", "vue",
               "typescript", "python", "golang", "java", "c++", "rust", "sql", "postgres", "mysql",
               "redis", "kafka", "docker", "kubernetes", "aws", "pytorch", "transformer", "embedding",
               "vector", "检索", "向量", "大模型", "嵌入式", "linux", "node", "graphql", "spark"]


def _text(raw: str) -> str:
    t = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", raw or "", flags=re.S | re.I)
    t = re.sub(r"<br\s*/?>|</p>|</li>|</div>", "\n", t, flags=re.I)
    t = re.sub(r"<[^>]+>", " ", t)
    return re.sub(r"[ \t]+", " ", html.unescape(t)).strip()


def _tags(text: str, extra: list[str] | None = None) -> list[str]:
    low = text.lower()
    hit = [k for k in _SKILL_KEYS if k in low]
    for e in extra or []:
        e = e.strip().lower()
        if e and e not in hit and len(e) <= 24:
            hit.append(e)
    return hit[:10]


def _dt(value) -> datetime | None:
    if not value:
        return None
    try:
        if isinstance(value, (int, float)):
            return datetime.fromtimestamp(value, tz=timezone.utc)
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except (ValueError, OSError, OverflowError):
        return None


def _match_query(row: dict, tokens: list[str]) -> bool:
    if not tokens:
        return True
    blob = f"{row['title']} {row['company']} {' '.join(row['tags'])} {row['raw_text'][:1500]}".lower()
    return any(t in blob for t in tokens)


async def _remotive(c: httpx.AsyncClient, tokens: list[str]) -> list[dict]:
    r = await c.get("https://remotive.com/api/remote-jobs", params={"limit": 60})
    r.raise_for_status()
    out = []
    for j in r.json().get("jobs", []):
        body = _text(j.get("description", ""))
        row = {
            "source": "remotive", "source_url": j.get("url", ""),
            "company": j.get("company_name", ""), "title": j.get("title", ""),
            "location": j.get("candidate_required_location", ""), "salary": j.get("salary", ""),
            "tags": _tags(body, j.get("tags", [])), "raw_text": body[:6000],
            "posted_at": _dt(j.get("publication_date")),
        }
        if row["source_url"] and _match_query(row, tokens):
            out.append(row)
    return out


async def _remoteok(c: httpx.AsyncClient, tokens: list[str]) -> list[dict]:
    r = await c.get("https://remoteok.com/api")
    r.raise_for_status()
    out = []
    for j in r.json()[1:]:
        if not isinstance(j, dict) or not j.get("url"):
            continue
        body = _text(j.get("description", ""))
        lo, hi = j.get("salary_min"), j.get("salary_max")
        salary = f"${lo // 1000}k-{hi // 1000}k" if lo and hi else ""
        row = {
            "source": "remoteok", "source_url": j["url"],
            "company": j.get("company", ""), "title": j.get("position", ""),
            "location": j.get("location", "") or "Remote", "salary": salary,
            "tags": _tags(body, j.get("tags", [])), "raw_text": body[:6000],
            "posted_at": _dt(j.get("date") or j.get("epoch")),
        }
        if _match_query(row, tokens):
            out.append(row)
    return out


async def _jobicy(c: httpx.AsyncClient, tokens: list[str]) -> list[dict]:
    r = await c.get("https://jobicy.com/api/v2/remote-jobs", params={"count": 50})
    r.raise_for_status()
    out = []
    for j in r.json().get("jobs", []):
        body = _text(j.get("jobExcerpt", "") or j.get("jobDescription", ""))
        row = {
            "source": "jobicy", "source_url": j.get("url", ""),
            "company": j.get("companyName", ""), "title": j.get("jobTitle", ""),
            "location": j.get("jobGeo", "") or "Remote", "salary": j.get("annualSalary", ""),
            "tags": _tags(body, j.get("jobIndustry", []) + j.get("jobType", [])),
            "raw_text": body[:6000], "posted_at": _dt(j.get("pubDate")),
        }
        if row["source_url"] and _match_query(row, tokens):
            out.append(row)
    return out


async def _hn(c: httpx.AsyncClient, tokens: list[str]) -> list[dict]:
    r = await c.get("https://hn.algolia.com/api/v1/search",
                    params={"tags": "story,author_whoishiring", "hitsPerPage": 1})
    r.raise_for_status()
    hits = r.json().get("hits", [])
    if not hits:
        return []
    item = await c.get(f"https://hn.algolia.com/api/v1/items/{hits[0]['objectID']}")
    item.raise_for_status()
    out = []
    for ch in item.json().get("children", []):
        body = _text(ch.get("text", ""))
        if not body or len(body) < 80:
            continue
        head = body.split("\n")[0]
        company = re.split(r"\s*[|–—-]\s*", head)[0].strip()[:60]
        title = head[len(company):].strip(" |–—-")[:80] or "Engineering role"
        row = {
            "source": "hn", "source_url": f"https://news.ycombinator.com/item?id={ch['id']}",
            "company": company, "title": title,
            "location": "Remote / see post", "salary": "",
            "tags": _tags(body), "raw_text": body[:6000],
            "posted_at": _dt(ch.get("created_at_i")),
        }
        if _match_query(row, tokens):
            out.append(row)
    return out[:40]


def _kw(tokens: list[str]) -> str:
    return tokens[0] if tokens else "AI"


def _cn_row(source: str, url: str, company: str, title: str, location: str,
            salary: str, body: str, posted) -> dict:
    return {"source": source, "source_url": url, "company": company, "title": title,
            "location": location, "salary": salary, "tags": _tags(f"{title}\n{body}"),
            "raw_text": body[:6000], "posted_at": _dt(posted)}


async def _tencent(c: httpx.AsyncClient, tokens: list[str]) -> list[dict]:
    r = await c.get("https://careers.tencent.com/tencentcareer/api/post/Query",
                    params={"timestamp": int(datetime.now(tz=timezone.utc).timestamp() * 1000),
                            "keyword": _kw(tokens), "pageIndex": 1, "pageSize": 40,
                            "language": "zh-cn", "area": "cn"})
    r.raise_for_status()
    posts = (r.json().get("Data") or {}).get("Posts") or []
    sem = asyncio.Semaphore(8)

    async def one(j: dict) -> dict | None:
        body = _text(j.get("Responsibility", ""))
        async with sem:
            try:
                d = await c.get("https://careers.tencent.com/tencentcareer/api/post/ByPostId",
                                params={"postId": j.get("PostId"), "language": "zh-cn"})
                full = d.json().get("Data") or {}
                body = _text(f"{full.get('Responsibility', '')}\n任职要求：{full.get('Requirement', '')}")
            except (httpx.HTTPError, ValueError):
                pass
        url = j.get("PostURL", "")
        if url and not url.startswith("http"):
            url = "https://careers.tencent.com/" + url.lstrip("/")
        row = _cn_row("tencent", url, j.get("ComName") or "腾讯", j.get("RecruitPostName", ""),
                      j.get("LocationName", ""), "", body, j.get("LastUpdateTime"))
        return row if row["source_url"] and _match_query(row, tokens) else None

    got = await asyncio.gather(*[one(j) for j in posts])
    return [x for x in got if x]


async def _netease(c: httpx.AsyncClient, tokens: list[str]) -> list[dict]:
    r = await c.post("https://hr.163.com/api/hr163/position/queryPage",
                     json={"currentPage": 1, "pageSize": 40, "keyword": _kw(tokens)})
    r.raise_for_status()
    out = []
    for j in (r.json().get("data") or {}).get("list") or []:
        body = _text(f"{j.get('description', '')}\n任职要求：{j.get('requirement', '')}")
        url = j.get("beeUrl") or f"https://hr.163.com/job/detail?id={j.get('id', '')}"
        row = _cn_row("netease", url, "网易", j.get("name", ""),
                      "、".join(j.get("workPlaceNameList") or []), "", body, j.get("updateTime"))
        if row["source_url"] and _match_query(row, tokens):
            out.append(row)
    return out


async def _alibaba(c: httpx.AsyncClient, tokens: list[str]) -> list[dict]:
    await c.get("https://talent.alibaba.com/off-campus/position-list?lang=zh")
    csrf = c.cookies.get("XSRF-TOKEN", domain="talent.alibaba.com") or c.cookies.get("XSRF-TOKEN")
    if not csrf:
        raise RuntimeError("未拿到 XSRF-TOKEN（站点风控或接口变更）")
    r = await c.post("https://talent.alibaba.com/position/search",
                     json={"keyword": _kw(tokens), "pageIndex": 1, "pageSize": 40,
                           "channel": "group_official_site", "_csrf": csrf},
                     headers={"x-xsrf-token": csrf,
                              "referer": "https://talent.alibaba.com/off-campus/position-list?lang=zh"})
    r.raise_for_status()
    out = []
    for j in (r.json().get("content") or {}).get("datas") or []:
        body = _text(f"{j.get('description', '')}\n任职要求：{j.get('requirement', '')}")
        url = j.get("positionUrl", "")
        if url and not url.startswith("http"):
            url = "https://talent.alibaba.com" + url
        row = _cn_row("alibaba", url, "阿里巴巴", j.get("name", ""),
                      "、".join(j.get("workLocations") or []), "", body, j.get("publishTime"))
        if row["source_url"] and _match_query(row, tokens):
            out.append(row)
    return out


async def _sxs_font_map(c: httpx.AsyncClient, page: str) -> dict[str, str]:
    """实习僧用自定义字体把数字/字母映射到私用区码点，按字体 cmap 还原。"""
    from fontTools.ttLib import TTFont

    m = re.search(r"src: url\((/interns/iconfonts/file[^)]*)\)", page)
    if not m:
        return {}
    fr = await c.get("https://www.shixiseng.com" + m.group(1))
    fr.raise_for_status()
    cmap = TTFont(io.BytesIO(fr.content)).getBestCmap()
    return {chr(k): chr(int(v[3:], 16)) for k, v in cmap.items()
            if k >= 0xE000 and isinstance(v, str) and v.startswith("uni")}


def _sxs_decode(s: str, fmap: dict[str, str]) -> str:
    s = html.unescape(html.unescape(s or ""))
    return "".join(fmap.get(ch, ch) for ch in s).strip()


async def _shixiseng(c: httpx.AsyncClient, tokens: list[str]) -> list[dict]:
    r = await c.get("https://www.shixiseng.com/interns",
                    params={"keyword": _kw(tokens), "type": "intern"})
    r.raise_for_status()
    page = r.text
    fmap = await _sxs_font_map(c, page)
    cards = re.split(r'(?=<div data-intern-id=")', page)[1:21]
    sem = asyncio.Semaphore(6)

    async def one(card: str) -> dict | None:
        mu = re.search(r'href="(https://www\.shixiseng\.com/intern/[^"?]+)', card)
        mt = re.search(r'class="title ellipsis font"[^>]*>([^<]*)<', card)
        mc = re.search(r'<a title="([^"]*)" href="javascript:;" class="title ellipsis"', card)
        if not mu or not mt:
            return None
        city = re.search(r'class="city ellipsis"[^>]*>([^<]*)<', card)
        salary = re.search(r'class="day font"[^>]*>([^<]*)<', card)
        labels = re.findall(r'class="intern-label"[^>]*>([^<]*)<', card)
        title = _sxs_decode(mt.group(1), fmap)
        company = html.unescape(mc.group(1)) if mc else ""
        loc = city.group(1).strip() if city else ""
        pay = _sxs_decode(salary.group(1), fmap) if salary else ""
        body, week, months, degree = "", "", "", ""
        async with sem:
            try:
                d = await c.get(mu.group(1))
                t = d.text
                md = re.search(r'class="job_detail"[^>]*>([\s\S]*?)</div>', t)
                body = _text(md.group(1)) if md else ""
                mw = re.search(r'class="job_week cutom_font"[^>]*>([^<]*)<', t)
                mm = re.search(r'class="job_time cutom_font"[^>]*>([^<]*)<', t)
                ma = re.search(r'class="job_academic"[^>]*>([^<]*)<', t)
                week = _sxs_decode(mw.group(1), fmap) if mw else ""
                months = _sxs_decode(mm.group(1), fmap) if mm else ""
                degree = ma.group(1).strip() if ma else ""
                if not pay:
                    mp = re.search(r'class="job_money cutom_font"[^>]*>([^<]*)<', t)
                    pay = _sxs_decode(mp.group(1), fmap) if mp else ""
            except httpx.HTTPError:
                pass
        meta = f"\n城市：{loc}　薪资：{pay}　出勤：{week}　周期：{months}　学历：{degree}"
        if labels:
            meta += f"\n福利：{'、'.join(labels)}"
        row = _cn_row("shixiseng", mu.group(1), company, title, loc, pay,
                      (body or title) + meta, None)
        return row if _match_query(row, tokens) else None

    got = await asyncio.gather(*[one(x) for x in cards])
    return [x for x in got if x]


async def _v2ex(c: httpx.AsyncClient, tokens: list[str]) -> list[dict]:
    r = await c.get("https://www.v2ex.com/api/topics/show.json", params={"node_name": "jobs"})
    r.raise_for_status()
    out = []
    for t in r.json():
        if not isinstance(t, dict) or not t.get("url"):
            continue
        title = str(t.get("title") or "").strip()
        body = _text(t.get("content_rendered") or t.get("content") or "")
        loc_m = re.search(r"(北京|上海|深圳|杭州|广州|成都|远程|南京|武汉|苏州|西安|天津)", f"{title} {body}")
        sal_m = re.search(r"\d+\s*[kK千]\s*[-~至]\s*\d+\s*[kK千]", f"{title} {body}")
        comp_m = re.search(r"[【\[]([^【\[\]】]{2,18})[】\]]", title)
        company = comp_m.group(1).strip() if comp_m and not any(w in comp_m.group(1) for w in ("招聘", "内推", "远程", "急招")) else ""
        if not company:
            p = re.split(r"\s*[|｜\-—]\s*", title)
            company = p[0].strip()[:24] if len(p) >= 2 else "V2EX直招"
        row = _cn_row(
            "v2ex", str(t["url"]), company, title[:120],
            loc_m.group(1) if loc_m else "", sal_m.group(0) if sal_m else "",
            body[:6000], t.get("created"),
        )
        if _match_query(row, tokens):
            out.append(row)
    return out[:30]


_FETCHERS = {"tencent": _tencent, "alibaba": _alibaba, "netease": _netease, "shixiseng": _shixiseng,
             "v2ex": _v2ex, "remotive": _remotive, "remoteok": _remoteok, "jobicy": _jobicy, "hn": _hn}


async def crawl(query: str, sources: list[str]) -> tuple[list[dict], list[dict]]:
    tokens = [t for t in re.split(r"[\s,，/]+", (query or "").lower()) if t]
    wanted = [s for s in sources if s in _FETCHERS] or list(_FETCHERS)
    rows: list[dict] = []
    statuses: list[dict] = []
    async with httpx.AsyncClient(timeout=15, trust_env=False, follow_redirects=True, headers=UA) as c:
        results = await asyncio.gather(*[_FETCHERS[s](c, tokens) for s in wanted], return_exceptions=True)
    for s, res in zip(wanted, results):
        meta = SOURCES[s]
        if isinstance(res, Exception):
            statuses.append({"source": s, "label": meta["label"], "home": meta["home"],
                             "region": meta.get("region", "global"),
                             "ok": False, "count": 0, "error": f"{type(res).__name__}: {res}"[:160]})
        else:
            rows.extend(res)
            statuses.append({"source": s, "label": meta["label"], "home": meta["home"],
                             "region": meta.get("region", "global"),
                             "ok": True, "count": len(res), "error": ""})
    return rows, statuses