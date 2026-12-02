"""P2 验收：面试复盘定向补课 / 自我介绍+求职信生成。
用法: PYTHONIOENCODING=utf-8 python tests/test_p2.py  （需后端已启动，离线 mock 即可）"""
import httpx

BASE = "http://localhost:8000/api"
c = httpx.Client(timeout=120, trust_env=False)

pid = c.get(f"{BASE}/profiles").json()[0]["id"]

# ---- 面试复盘：被问倒的题 → 定向补课 ----
d = c.post(f"{BASE}/profiles/{pid}/debrief", json={"question": "RAG 的 rerank 怎么做？embedding 模型怎么选？", "answer": "", "company": "某厂"}).json()
assert d["resources"] or d["search_keywords"], d
assert all(r["url"].startswith("http") for r in d["resources"]), "资源链接必须真实"
did = d["id"]
lst = c.get(f"{BASE}/profiles/{pid}/debrief").json()
assert any(x["id"] == did for x in lst)
c.patch(f"{BASE}/profiles/{pid}/debrief/{did}", json={"status": "done"})
print(f"[OK] 复盘: tags={d['tags']} resources={len(d['resources'])} est_hours={d['est_hours']}")

# ---- 生成：自我介绍 + 求职信 ----
for kind in ("self_intro", "cover_letter"):
    g = c.post(f"{BASE}/profiles/{pid}/generate", json={"kind": kind}).json()
    assert g["text"] and len(g["text"]) > 30, g
    print(f"[OK] 生成 {g['label']}: {len(g['text'])}字 -> {g['text'][:40]}…")

# 清理复盘测试条目
c.delete(f"{BASE}/profiles/{pid}/debrief/{did}")
print("\nP2 后端验收通过 [OK]")