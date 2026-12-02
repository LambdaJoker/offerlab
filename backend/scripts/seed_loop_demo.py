"""闭环回升演示档案：击穿 → 采纳降级 → 补课完成 → 再拷打 → 防线回升。
用法: python scripts/seed_loop_demo.py  （需后端已启动）
只新建/重建「演示·闭环回升局」这一份档案，不触碰其它档案。"""
import json
from pathlib import Path

import httpx

BASE = "http://localhost:8000/api"
NAME = "演示·闭环回升局"
c = httpx.Client(timeout=180, trust_env=False)
SAMPLE = json.loads((Path(__file__).parents[2] / "examples" / "sample_resume.json").read_text(encoding="utf-8"))

LONG = ("我们采用按语义段落切分chunk并重叠128token，embedding选bge-large因为中文检索评测最优，"
        "用Top-5召回率与人工标注集评估检索效果，rerank用bge-reranker交叉编码提升精度，"
        "幻觉通过引用溯源与拒答阈值处理。首先背景是检索不准，然后行动是混合检索，结果召回从71%提升到89%。")


def run_grill(pid: str, answer: str) -> dict:
    sid = c.post(f"{BASE}/grill/sessions", json={"profile_id": pid, "difficulty": "pressure"}).json()["session_id"]
    for _ in range(12):
        if c.post(f"{BASE}/grill/sessions/{sid}/answer", json={"answer": answer}).json()["ended"]:
            break
    rep = c.get(f"{BASE}/grill/sessions/{sid}/report").json()
    rep["session_id"] = sid
    return rep


for p in c.get(f"{BASE}/profiles").json():
    if p["name"] == NAME:
        c.delete(f"{BASE}/profiles/{p['id']}")

pid = c.post(f"{BASE}/profiles", json={"name": NAME, "target_role": "AI 应用开发工程师"}).json()["id"]
c.post(f"{BASE}/profiles/{pid}/resume/import", json=SAMPLE)

first = run_grill(pid, "不知道。")
print(f"[1] 首轮压力面: {first['summary']}  suspicion={first['suspicion']}")

applied = 0
for it in first["items"]:
    if it["conclusion"] == "broken":
        c.post(f"{BASE}/profiles/{pid}/suggestions/{it['target']}/apply",
               json={"session_id": first["session_id"], "action": "downgrade"})
        applied += 1
print(f"[2] 一键采纳降级 {applied} 条，简历已回写")

gaps = c.get(f"{BASE}/profiles/{pid}/gaps").json()
for g in gaps:
    if g["status"] == "open":
        c.patch(f"{BASE}/profiles/{pid}/gaps/{g['id']}", json={"status": "done"})
print(f"[3] 补课清单 {len(gaps)} 个缺口全部标记完成（B站中文精品课）")

second = run_grill(pid, LONG)
print(f"[4] 补课后复测: {second['summary']}  suspicion={second['suspicion']}")

ov = next(p for p in c.get(f"{BASE}/overview").json()["profiles"] if p["id"] == pid)
print(f"[5] 防线回升 {ov['grill']['recovered']} 条（首轮击穿 {ov['grill']['first_broken']} → 本轮 {ov['grill']['broken']}）")
print(f"    profile={pid} next={ov['next']['label']}")
print("\n闭环回升演示档案预置完成 [OK]")