"""自定义课程回归：链接归一化 / 判重 / 批量导入。
用法: PYTHONIOENCODING=utf-8 python tests/test_custom_resources.py  （需后端已启动）"""
import httpx

BASE = "http://localhost:8000/api"
c = httpx.Client(timeout=120, trust_env=False)


def clean():
    for row in c.get(f"{BASE}/custom-resources").json():
        c.delete(f"{BASE}/custom-resources/{row['id']}")


clean()
assert c.get(f"{BASE}/custom-resources").json() == [], "起点应为空"

# ---- 归一化：统计参数 / 尾斜杠 / 大小写主机都算同一门 ----
r = c.post(f"{BASE}/custom-resources", json={"title": "归一化课程", "url": "https://Example.com/course/a/?utm_source=x&gclid=1"})
assert r.status_code == 201, r.text
assert r.json()["url"] == "https://example.com/course/a", r.json()["url"]
r = c.post(f"{BASE}/custom-resources", json={"title": "重复", "url": "https://example.com/course/a"})
assert r.status_code == 409 and "归一化课程" in r.text, r.text
print("[OK] 归一化 + 单条判重 409")

# ---- 批量：同批重复 / 库内重复 / 可补救跳过 / 不可补救跳过 ----
lib = c.get(f"{BASE}/resources?limit=1&offset=0").json()["items"][0]
res = c.post(f"{BASE}/custom-resources/batch", json={"items": [
    {"url": "https://example.com/course/b?utm_medium=y", "title": "批量课程 B"},
    {"url": "https://example.com/course/b/", "title": "同批重复"},
    {"url": lib["url"], "title": "库内已有"},
    {"url": "https://example.com/course/no-title", "title": ""},
    {"url": "ftp://example.com/x", "title": "格式错误"},
]}).json()
assert res["created"] == 1 and res["skipped"] == 4, res
created, same_batch, in_lib, no_title, bad = res["results"]
assert created["status"] == "created" and created["url"] == "https://example.com/course/b", created
assert same_batch["status"] == "skipped" and "自定义课程" in same_batch["reason"], same_batch
assert in_lib["status"] == "skipped" and "精选库" in in_lib["reason"], in_lib
assert no_title["status"] == "skipped" and no_title.get("retryable") is True, no_title
assert bad["status"] == "skipped" and not bad.get("retryable"), bad
print(f"[OK] 批量导入: created={res['created']} skipped={res['skipped']}（可补救项带 retryable）")

# ---- 批量：整批只扫一次库，50 条重复应当很快且全部跳过 ----
import time  # noqa: E402

t0 = time.perf_counter()
res = c.post(f"{BASE}/custom-resources/batch", json={
    "items": [{"url": "https://example.com/course/b", "title": f"重复 {i}"} for i in range(50)],
}).json()
cost = (time.perf_counter() - t0) * 1000
assert res["created"] == 0 and res["skipped"] == 50, res
print(f"[OK] 50 条重复全部跳过，耗时 {cost:.0f} ms")

# ---- 编辑：排除自身后可保存，撞另一条自定义课程 409 ----
rows = c.get(f"{BASE}/custom-resources").json()
ids = {r["title"]: r["id"] for r in rows}
r = c.patch(f"{BASE}/custom-resources/{ids['批量课程 B']}", json={"title": "批量课程 B", "url": "https://example.com/course/b"})
assert r.status_code == 200, r.text
r = c.patch(f"{BASE}/custom-resources/{ids['归一化课程']}", json={"title": "归一化课程", "url": "https://example.com/course/b"})
assert r.status_code == 409, r.text
print("[OK] 编辑排除自身 / 撞另一条 409")

clean()
assert c.get(f"{BASE}/custom-resources").json() == [], "清理后应为空"
print("\n自定义课程回归通过 [OK]")
