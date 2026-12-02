"""D8 验收（M2 保底）：击穿→补课清单(真实资源)→一键采纳回写→勾选完成→再拷打入口。"""
import json
import sys
from pathlib import Path

import httpx

BASE = "http://localhost:8000/api"
PID = sys.argv[1]
c = httpx.Client(timeout=60, trust_env=False)

# 0) 重导入示例简历，保证验收可重复
sample = json.loads((Path(__file__).parents[2] / "examples" / "sample_resume.json").read_text(encoding="utf-8"))
r = c.post(f"{BASE}/profiles/{PID}/resume/import", json=sample)
assert r.status_code == 200, r.text

# 1) 压力面短答案局，制造击穿
sid = c.post(f"{BASE}/grill/sessions", json={"profile_id": PID, "difficulty": "pressure"}).json()["session_id"]
for _ in range(12):
    if c.post(f"{BASE}/grill/sessions/{sid}/answer", json={"answer": "不知道。"}).json()["ended"]:
        break
rep = c.get(f"{BASE}/grill/sessions/{sid}/report").json()
broken = [i for i in rep["items"] if i["conclusion"] == "broken"]
assert broken, "应有击穿条目"
print("击穿:", [b["target"] for b in broken])

# 2) 补课清单：缺口→资源→学时，资源真实可点开
gaps = c.get(f"{BASE}/profiles/{PID}/gaps").json()
assert gaps, "应生成补课缺口"
rag_gap = next((g for g in gaps if "rag" in g["tags"]), None)
assert rag_gap, "RAG 击穿应映射到 rag 标签缺口"
assert rag_gap["resources"], "RAG 缺口应命中精选资源"
for r in rag_gap["resources"]:
    assert r["url"].startswith("http"), "资源链接必须真实"
    print("  资源:", r["quality_tier"], r["title"], r["url"])
print("缺口数:", len(gaps), "| RAG 缺口预计学时:", rag_gap["est_hours"])
for g in gaps:
    if not g["resources"]:
        assert g["search_keywords"], "库外缺口只给搜索关键词"

# 3) 一键采纳措辞降级回写简历
target = broken[0]["target"]
before = c.get(f"{BASE}/profiles/{PID}/resume").json()
r = c.post(f"{BASE}/profiles/{PID}/suggestions/{target}/apply", json={"session_id": sid, "action": "downgrade"})
assert r.status_code == 200, r.text
after = r.json()["resume"]
assert after != before, "采纳后简历应变化"
print("采纳降级:", target, "→ v", r.json()["version"])

# 4) 勾选完成 → 状态 done（再拷打入口由前端提供）
gid = rag_gap["id"]
r = c.patch(f"{BASE}/profiles/{PID}/gaps/{gid}", json={"status": "done"})
assert r.status_code == 200 and r.json()["status"] == "done"
print("勾选完成:", gid)

print("\nD8 闭环验收通过 [OK] (M2)")