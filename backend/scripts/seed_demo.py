"""演示数据预置（§8 风险对策：预置示例档案的完整拷打会话缓存，兜底录屏）。
用法: python scripts/seed_demo.py  （需后端已启动）
创建两份演示档案：压力面击穿局 / HR 守住局，各带完整报告+补课清单。"""
import json
from pathlib import Path

import httpx

BASE = "http://localhost:8000/api"
c = httpx.Client(timeout=120, trust_env=False)
SAMPLE = json.loads((Path(__file__).parents[2] / "examples" / "sample_resume.json").read_text(encoding="utf-8"))

LONG = ("我们采用按语义段落切分chunk并重叠128token，embedding选bge-large因为中文检索评测最优，"
        "用Top-5召回率与人工标注集评估检索效果，rerank用bge-reranker交叉编码提升精度，"
        "幻觉通过引用溯源与拒答阈值处理。首先背景是检索不准，然后行动是混合检索，结果召回从71%提升到89%。")

CONFIGS = [
    ("演示·压力面击穿局", "pressure", "不知道。"),
    ("演示·HR守住局", "hr", LONG),
]

existing = c.get(f"{BASE}/profiles").json()
for name, _, _ in CONFIGS:
    for p in existing:
        if p["name"] == name:
            c.delete(f"{BASE}/profiles/{p['id']}")

for name, diff, answer in CONFIGS:
    p = c.post(f"{BASE}/profiles", json={"name": name, "target_role": "AI 应用开发工程师"}).json()
    pid = p["id"]
    c.post(f"{BASE}/profiles/{pid}/resume/import", json=SAMPLE)
    sid = c.post(f"{BASE}/grill/sessions", json={"profile_id": pid, "difficulty": diff}).json()["session_id"]
    for _ in range(12):
        if c.post(f"{BASE}/grill/sessions/{sid}/answer", json={"answer": answer}).json()["ended"]:
            break
    rep = c.get(f"{BASE}/grill/sessions/{sid}/report").json()
    print(f"{name}: profile={pid} session={sid} summary={rep['summary']}")

print("\n演示数据预置完成 [OK]")