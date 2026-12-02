"""D4-5 验收：接口层完整跑一局压力面，判定可追溯到考点ID与轮次。"""
import sys

import httpx

BASE = "http://localhost:8000/api"
PID = sys.argv[1]
c = httpx.Client(timeout=60, trust_env=False)

r = c.post(f"{BASE}/grill/sessions", json={"profile_id": PID, "difficulty": "pressure"})
assert r.status_code == 200, r.text
sid = r.json()["session_id"]
print("开局压力面:", sid)

ended = False
for i in range(12):
    r = c.post(f"{BASE}/grill/sessions/{sid}/answer", json={"answer": "不知道。"})
    assert r.status_code == 200, r.text
    ended = r.json()["ended"]
    if ended:
        print(f"第{i+1}轮后收网")
        break
assert ended, "12轮未收网"

r = c.get(f"{BASE}/grill/sessions/{sid}/report")
assert r.status_code == 200, r.text
rep = r.json()
print("总评:", rep["summary"], "怀疑度:", rep["suspicion"], "轮次:", rep["turns"])
assert rep["summary"]["broken"] > 0, "压力面短答案应击穿至少一条"
for it in rep["items"]:
    if it["conclusion"] == "broken":
        assert it["missed_points"], "击穿条目必须有未命中考点"
        assert it["defense"] < 30
        print(" 击穿:", it["target"], "防线", it["defense"], "未命中", [p["id"] for p in it["missed_points"]], "|", it["suggestion"])

# 长答案局应能守住
r = c.post(f"{BASE}/grill/sessions", json={"profile_id": PID, "difficulty": "hr"})
sid2 = r.json()["session_id"]
long_answer = "我们采用按语义段落切分chunk并重叠128token，embedding选bge-large因为中文检索评测最优，用Top-5召回率与人工标注集评估检索效果，rerank用bge-reranker交叉编码提升精度，幻觉通过引用溯源与拒答阈值处理。"
for i in range(12):
    r = c.post(f"{BASE}/grill/sessions/{sid2}/answer", json={"answer": long_answer})
    if r.json()["ended"]:
        break
rep2 = c.get(f"{BASE}/grill/sessions/{sid2}/report").json()
print("长答案局总评:", rep2["summary"])
assert rep2["summary"]["held"] > 0, "长答案应守住至少一条"

print("\nD4-5 引擎验收通过 ✓")