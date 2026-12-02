"""B站课程入库工具：逐个校验 BV 号，只把接口真实返回的条目写进精选库（绝不编造链接）。

用法（在 backend/ 下）：
    PYTHONIOENCODING=utf-8 .venv/Scripts/python.exe tools/ingest_bilibili.py candidates.json

candidates.json 形如 [{"bvid": "BV1hE411t7RN", "tags": ["pytorch", "dl"], "lang": "zh"}]，
tags 取自 app/grill/gaps.py 的标签词表。校验失败（-404 / 稿件不可见 / 风控）的候选直接丢弃。
标题、UP主、集数、总时长、播放量全部来自 api.bilibili.com/x/web-interface/view；
播放量 ≥10 万记 A 级，否则 B 级；学时 = 各分 P 时长之和。入库后重启后端即自动 upsert 并刷新缺口选课。
"""
import asyncio
import json
import sys
from pathlib import Path

import httpx

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                    "(KHTML, like Gecko) Chrome/126.0 Safari/537.36",
      "Referer": "https://www.bilibili.com/"}
LIB = Path(__file__).resolve().parents[1] / "app" / "data" / "resources.json"


async def verify(c: httpx.AsyncClient, cand: dict) -> dict | None:
    bv = cand["bvid"].strip()
    try:
        r = await c.get("https://api.bilibili.com/x/web-interface/view", params={"bvid": bv})
        j = r.json()
    except (httpx.HTTPError, ValueError) as e:
        print("ERR", bv, e)
        return None
    if j.get("code") != 0:
        print("DROP", bv, j.get("code"), j.get("message"))
        return None
    d = j["data"]
    pages = d.get("pages") or []
    secs = sum(p.get("duration") or 0 for p in pages) or d.get("duration") or 0
    views = (d.get("stat") or {}).get("view") or 0
    title = d.get("title", "").strip()
    row = {
        "id": f"bv-{bv}",
        "title": title[:120],
        "url": f"https://www.bilibili.com/video/{bv}",
        "type": "video",
        "skill_tags": cand["tags"],
        "quality_tier": "A" if views >= 100000 else "B",
        "est_hours": max(0.5, round(secs / 3600, 1)),
        "platform": "bilibili",
        "lang": cand.get("lang", "zh"),
        "author": (d.get("owner") or {}).get("name", "")[:40],
        "episodes": len(pages),
    }
    print("OK", bv, "|", row["author"], "|", title[:40], "|", row["episodes"], "集",
          row["est_hours"], "h", views, "播放", row["quality_tier"])
    return row


async def main(path: str) -> None:
    cands = json.loads(Path(path).read_text(encoding="utf-8"))
    lib = json.loads(LIB.read_text(encoding="utf-8"))
    have = {r["url"] for r in lib}
    sem = asyncio.Semaphore(4)
    async with httpx.AsyncClient(timeout=20, trust_env=False, follow_redirects=True, headers=UA) as c:
        async def one(x):
            async with sem:
                return await verify(c, x)
        got = await asyncio.gather(*[one(x) for x in cands])
    added = 0
    for row in got:
        if row and row["url"] not in have:
            lib.append(row)
            have.add(row["url"])
            added += 1
    LIB.write_text(json.dumps(lib, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"candidates={len(cands)} verified={sum(1 for x in got if x)} added={added} library={len(lib)}")


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1]))