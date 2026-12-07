"""用户自定义课程：与精选库分开存储，只由用户自己维护（新增 / 查看 / 编辑 / 删除）。"""
import re
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.profiles import new_id
from app.automation.course_fetcher import inspect_bili_collection
from app.db import get_session
from app.grill.gaps import resource_dto
from app.models import CustomResource, DebriefItem, GapItem, Resource

router = APIRouter(prefix="/api/custom-resources", tags=["custom-resources"])

_URL_RE = re.compile(r"^https?://", re.IGNORECASE)
_TYPES = ("video", "course", "doc", "practice")
_BV_RE = re.compile(r"BV[0-9A-Za-z]{10}")
_AV_RE = re.compile(r"(?:^|/)[aA][vV](\d{1,12})(?:$|[/?#])")
# 与课程身份无关的统计参数：任何站点都去掉
_ANALYTICS_PARAMS = {
    "share_source", "share_medium", "share_plat", "share_session_id", "share_tag", "share_times",
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
    "gclid", "fbclid", "msclkid", "igshid", "_hsenc", "_hsmi",
}
# B 站站内参数（含分 P 序号 p）：只对 B 站链接剥离。
# 其它站点的 p / t / from / ref 往往是业务参数（分页、时间戳、来源页），剥掉会把不同课程判成同一门。
_BILI_PARAMS = {"vd_source", "spm_id_from", "from", "seid", "ref", "bbid", "ts", "t", "spm", "p"}


def _is_bili(url: str) -> bool:
    host = (urlsplit(url).hostname or "").lower()
    return host.endswith("bilibili.com") or host == "b23.tv"


def normalize_url(raw: str) -> str:
    """把链接归一成统一形态，用于判重与存储。

    - 去空白、协议与主机小写、B 站链接统一 https
    - B 站视频（路径里带 BV 号）一律归一成 https://www.bilibili.com/video/BVxxxx
    - B 站链接去掉站内参数与分 P 序号；其它站点只去统计参数，保留业务参数与锚点
    """
    url = (raw or "").strip()
    if not url:
        return ""
    try:
        parts = urlsplit(url)
    except ValueError:
        return url
    host = (parts.hostname or "").lower()
    bili = host.endswith("bilibili.com") or host == "b23.tv"
    if bili:
        scheme = "https"
        bv = _BV_RE.search(parts.path)  # 只认路径里的 BV，查询串里的 BV 字样不代表这是一条视频
        if bv:
            return f"https://www.bilibili.com/video/{bv.group(0)}"
        drop = _ANALYTICS_PARAMS | _BILI_PARAMS
        fragment = ""
    else:
        scheme = (parts.scheme or "https").lower()
        drop = _ANALYTICS_PARAMS
        fragment = parts.fragment  # #/route 常常就是页面身份，丢了会把不同页面判成同一门
    query = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=False) if k.lower() not in drop]
    netloc = host if not parts.port else f"{host}:{parts.port}"
    return urlunsplit((scheme, netloc, parts.path.rstrip("/") or "/", urlencode(query), fragment))


async def _duplicate_index(session: AsyncSession, exclude_id: str | None = None) -> dict[str, tuple[str, str]]:
    """把自定义课程与精选库的链接各扫一遍，归一化后建成 {链接: (来源, 课程名)}。

    批量导入时建一次就能复用，不必每条都全表扫描并重新归一化。
    """
    index: dict[str, tuple[str, str]] = {}
    for rurl, rtitle in (await session.execute(select(Resource.url, Resource.title))).all():
        key = normalize_url(rurl)
        if key:
            index.setdefault(key, ("library", rtitle))
    for rid, rurl, rtitle in (
        await session.execute(select(CustomResource.id, CustomResource.url, CustomResource.title))
    ).all():
        if rid == exclude_id:
            continue
        key = normalize_url(rurl)
        if key:
            index[key] = ("custom", rtitle)  # 自定义课程优先于精选库
    return index


async def _find_duplicate(
    session: AsyncSession,
    url: str,
    exclude_id: str | None = None,
    index: dict[str, tuple[str, str]] | None = None,
) -> tuple[str, str | None]:
    """按归一化链接判重，返回 (来源, 课程名)：custom / library / 空串。

    index 已由调用方建好时直接查表（批量导入），否则现查一次。
    """
    target = normalize_url(url)
    if not target:
        return "", None
    if index is None:
        index = await _duplicate_index(session, exclude_id)
    return index.get(target, ("", None))


class CustomResourceBody(BaseModel):
    title: str = Field(min_length=2, max_length=120)
    url: str = Field(min_length=8, max_length=500)
    skill_tags: list[str] = Field(default_factory=list, max_length=6)
    est_hours: float = Field(default=1.0, ge=0.1, le=200)
    type: str = "video"
    author: str = Field(default="", max_length=60)
    note: str = Field(default="", max_length=200)


@router.get("")
async def list_custom_resources(session: AsyncSession = Depends(get_session)):
    rows = (await session.scalars(
        select(CustomResource).order_by(CustomResource.created_at.desc())
    )).all()
    return [resource_dto(r) for r in rows]


@router.post("", status_code=201)
async def create_custom_resource(body: CustomResourceBody, session: AsyncSession = Depends(get_session)):
    title = body.title.strip()
    url = body.url.strip()
    if not title:
        raise HTTPException(422, "课程名不能为空")
    if not _URL_RE.match(url):
        raise HTTPException(422, "链接需以 http:// 或 https:// 开头")
    canonical = await _canonical_url(url)
    source, dup_title = await _find_duplicate(session, canonical)
    if source == "custom":
        raise HTTPException(409, f"已有相同链接的自定义课程「{dup_title}」")
    tags = list(dict.fromkeys(t.strip().lower() for t in body.skill_tags if t.strip()))[:6]
    row = CustomResource(
        id=new_id("cus"),
        title=title,
        url=canonical,
        type=body.type if body.type in _TYPES else "video",
        skill_tags=tags,
        est_hours=round(body.est_hours, 1),
        author=body.author.strip(),
        note=body.note.strip(),
    )
    session.add(row)
    await session.commit()
    return resource_dto(row)


class InspectBody(BaseModel):
    url: str = Field(min_length=8, max_length=500)
    exclude_id: str | None = None  # 编辑已有课程时，判重要排除自己


_UA = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
    "Referer": "https://www.bilibili.com/",
}


async def _resolve_bili_id(url: str) -> tuple[str, str] | None:
    """把 B 站链接解析成 ("bvid", BVxxx) 或 ("aid", 数字)；b23.tv 短链先跟随跳转。

    只认 B 站域名，且 BV / av 号只从路径里取：其它站点的链接、以及查询串里碰巧出现的 BV 字样，
    都不应该被当成 B 站视频。
    """
    if not _is_bili(url):
        return None
    parts = urlsplit(url)
    bv = _BV_RE.search(parts.path)
    if bv:
        return "bvid", bv.group(0)
    av = _AV_RE.search(parts.path)
    if av:
        return "aid", av.group(1)
    if (parts.hostname or "").lower() != "b23.tv":
        return None
    try:
        async with httpx.AsyncClient(timeout=10, trust_env=False, follow_redirects=True, headers=_UA) as client:
            resp = await client.get(url)
            final = str(resp.url)
    except httpx.HTTPError:
        return None
    if not _is_bili(final):
        return None
    final_path = urlsplit(final).path
    bv = _BV_RE.search(final_path)
    if bv:
        return "bvid", bv.group(0)
    av = _AV_RE.search(final_path)
    if av:
        return "aid", av.group(1)
    return None


async def _bili_view(url: str) -> dict:
    """解析 B 站链接并取视频信息。返回 {ok, bvid, data, reason}。

    - ok=True：data 为接口返回的视频信息，bvid 为规范化后的 BV 号（av 号也会换算成 BV）
    - ok=False：reason 说明原因；bvid 可能仍然已知（来自链接本身），仍可用于判重与存储
    """
    ident = await _resolve_bili_id(url)
    if not ident:
        return {
            "ok": False,
            "bvid": None,
            "data": {},
            "reason": "仅支持自动识别 B 站视频链接，其它链接请手动填写",
        }
    key, value = ident
    known = value if key == "bvid" else None
    try:
        async with httpx.AsyncClient(timeout=12, trust_env=False, follow_redirects=True, headers=_UA) as client:
            resp = await client.get("https://api.bilibili.com/x/web-interface/view", params={key: value})
            data = resp.json()
    except (httpx.HTTPError, ValueError):
        return {"ok": False, "bvid": known, "data": {}, "reason": "识别失败（网络或接口异常），请手动填写"}
    if not isinstance(data, dict) or data.get("code") != 0:
        message = (data.get("message") if isinstance(data, dict) else None) or "视频不存在"
        return {"ok": False, "bvid": known, "data": {}, "reason": f"识别失败：{message}"}
    info = data.get("data") or {}
    return {"ok": True, "bvid": info.get("bvid") or known, "data": info, "reason": ""}


def _bili_meta(data: dict) -> dict:
    pages = data.get("pages") or []
    secs = sum(p.get("duration") or 0 for p in pages) or data.get("duration") or 0
    return {
        "platform": "bilibili",
        "title": (data.get("title") or "").strip()[:120],
        "author": ((data.get("owner") or {}).get("name") or "")[:60],
        "est_hours": max(0.1, round(secs / 3600, 1)),
        "episodes": len(pages),
    }


async def _canonical_url(url: str) -> str:
    """判重与存储用的最终链接：短链 / av 号先解析成 BV 链接，解析不了就退回 normalize_url。"""
    if not _is_bili(url):
        return normalize_url(url)
    ident = await _resolve_bili_id(url)  # 路径里已有 BV 号时不会发请求
    if not ident:
        return normalize_url(url)
    if ident[0] == "bvid":
        return f"https://www.bilibili.com/video/{ident[1]}"
    view = await _bili_view(url)  # av 号要靠接口换算成 BV
    bvid = view.get("bvid")
    return f"https://www.bilibili.com/video/{bvid}" if bvid else normalize_url(url)


@router.post("/inspect")
async def inspect_url(body: InspectBody, session: AsyncSession = Depends(get_session)):
    """粘贴链接后自动识别课程信息（目前支持 B 站视频），并按归一化链接提示是否重复。

    先识别再判重：短链 / av 号要解析成 BV 之后，才知道它和库里已有的课程是不是同一门。
    """
    url = body.url.strip()
    if not _URL_RE.match(url):
        raise HTTPException(422, "链接需以 http:// 或 https:// 开头")

    view = await _bili_view(url)
    bvid = view.get("bvid")
    canonical = f"https://www.bilibili.com/video/{bvid}" if bvid else normalize_url(url)
    source, dup_title = await _find_duplicate(session, canonical, exclude_id=body.exclude_id)
    result = {
        "url": canonical,
        "duplicate": bool(source),
        "duplicate_source": source or None,
        "duplicate_title": dup_title,
    }
    if not view.get("ok"):
        return {**result, "ok": False, "reason": view.get("reason") or "识别失败，请手动填写"}
    return {**result, "ok": True, **_bili_meta(view.get("data") or {})}


class BatchItem(BaseModel):
    url: str = Field(min_length=8, max_length=500)
    title: str = Field(default="", max_length=120)  # 可留空：留空时自动识别 B 站标题


class BatchBody(BaseModel):
    items: list[BatchItem] = Field(min_length=1, max_length=50)


@router.post("/batch", status_code=201)
async def batch_create_custom_resources(body: BatchBody, session: AsyncSession = Depends(get_session)):
    """批量导入：逐条判重并创建，重复或无法识别的条目跳过并说明原因，互不影响。"""
    results: list[dict] = []
    created = 0
    index = await _duplicate_index(session)  # 整批只扫一次库，同批新增的课程也记进索引
    for item in body.items:
        url = item.url.strip()
        if not _URL_RE.match(url):
            results.append({"url": url, "status": "skipped", "reason": "链接需以 http:// 或 https:// 开头"})
            continue
        # 先识别再判重：短链 / av 号解析成 BV 之后才知道是不是重复；识别结果顺便当作标题来源
        view = await _bili_view(url)
        bvid = view.get("bvid")
        canonical = f"https://www.bilibili.com/video/{bvid}" if bvid else normalize_url(url)
        source, dup_title = await _find_duplicate(session, canonical, index=index)
        if source == "custom":
            results.append({"url": canonical, "status": "skipped", "reason": f"已存在相同链接的自定义课程「{dup_title}」"})
            continue
        if source == "library":
            results.append({"url": canonical, "status": "skipped", "reason": f"精选库已有「{dup_title}」，无需重复添加"})
            continue

        title = item.title.strip()
        author = ""
        est_hours = 1.0
        if len(title) < 2:
            if not view.get("ok"):
                results.append({
                    "url": canonical,
                    "status": "skipped",
                    "reason": view.get("reason") or "无法自动识别",
                    "retryable": True,  # 链接没问题，补上课程名就能导入
                })
                continue
            meta = _bili_meta(view.get("data") or {})
            title = meta["title"]
            author = meta["author"]
            est_hours = meta["est_hours"]
        if len(title) < 2:
            results.append({"url": canonical, "status": "skipped", "reason": "识别到的课程名过短，请手动添加", "retryable": True})
            continue

        row = CustomResource(
            id=new_id("cus"),
            title=title[:120],
            url=canonical,
            type="video",
            skill_tags=[],
            est_hours=round(est_hours, 1),
            author=author[:60],
            note="",
        )
        session.add(row)
        await session.flush()  # 同一批里的重复链接也要被判重
        index[normalize_url(row.url)] = ("custom", row.title)
        created += 1
        results.append({"url": row.url, "status": "created", "title": row.title})

    await session.commit()
    return {"created": created, "skipped": len(results) - created, "results": results}


@router.patch("/{rid}")
async def update_custom_resource(rid: str, body: CustomResourceBody, session: AsyncSession = Depends(get_session)):
    row = await session.get(CustomResource, rid)
    if row is None:
        raise HTTPException(404, "自定义课程不存在")
    title = body.title.strip()
    url = body.url.strip()
    if not title:
        raise HTTPException(422, "课程名不能为空")
    if not _URL_RE.match(url):
        raise HTTPException(422, "链接需以 http:// 或 https:// 开头")
    canonical = await _canonical_url(url)
    source, dup_title = await _find_duplicate(session, canonical, exclude_id=rid)
    if source == "custom":
        raise HTTPException(409, f"已有相同链接的自定义课程「{dup_title}」")
    row.title = title
    row.url = canonical
    row.type = body.type if body.type in _TYPES else "video"
    row.skill_tags = list(dict.fromkeys(t.strip().lower() for t in body.skill_tags if t.strip()))[:6]
    row.est_hours = round(body.est_hours, 1)
    row.author = body.author.strip()
    row.note = body.note.strip()
    await session.commit()
    return resource_dto(row)


@router.delete("/{rid}", status_code=204)
async def delete_custom_resource(rid: str, session: AsyncSession = Depends(get_session)):
    row = await session.get(CustomResource, rid)
    if row is None:
        raise HTTPException(404, "自定义课程不存在")
    for model in (GapItem, DebriefItem):
        for item in (await session.scalars(select(model))).all():
            if rid in (item.resource_ids or []):
                item.resource_ids = [x for x in item.resource_ids if x != rid]
    await session.delete(row)
    await session.commit()


class CollectionBody(BaseModel):
    url: str = Field(min_length=8, max_length=500)


@router.post("/inspect-collection")
async def inspect_collection(body: CollectionBody, session: AsyncSession = Depends(get_session)):
    """解析 B 站公开收藏夹或合集链接，返回全部已验真视频供一键批量导入。"""
    existing = set((await _duplicate_index(session)).keys())
    return await inspect_bili_collection(body.url, existing)
