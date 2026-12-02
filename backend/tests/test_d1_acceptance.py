"""D1 验收：导入示例简历 → 编辑 → 导出再导入无损 → 版本/回滚 → 校验报错精确到字段。"""
import json
import sys
from pathlib import Path

import httpx

BASE = "http://localhost:8000/api"
PID = sys.argv[1]
sample = json.loads(Path("../examples/sample_resume.json").read_text(encoding="utf-8"))
c = httpx.Client(timeout=30, trust_env=False)

r = c.post(f"{BASE}/profiles/{PID}/resume/import", json=sample)
assert r.status_code == 200, r.text
print("1. 导入示例简历 OK, version =", r.json()["version"])

edited = r.json()["resume"]
edited["projects"][0]["bullets"][0]["text"] += "（编辑测试）"
r = c.put(f"{BASE}/profiles/{PID}/resume", json=edited)
assert r.status_code == 200, r.text
v2 = r.json()["version"]
print("2. 编辑一条项目经历 OK, version =", v2)

r = c.get(f"{BASE}/profiles/{PID}/resume/export")
assert r.status_code == 200
exported = r.json()
assert exported["projects"][0]["bullets"][0]["text"].endswith("（编辑测试）")
assert "attachment" in r.headers["content-disposition"]
r = c.post(f"{BASE}/profiles/{PID}/resume/import", json=exported)
assert r.status_code == 200
roundtrip = r.json()["resume"]
a, b = dict(exported), dict(roundtrip)
a["x-meta"], b["x-meta"] = {}, {}
assert a == b, "导出再导入有损"
print("3. 导出 → 再导入无损 OK")

r = c.get(f"{BASE}/profiles/{PID}/resume/versions")
versions = r.json()
assert len(versions) >= 3
v2_row = next(v for v in versions if v["version"] == 2)
r = c.post(f"{BASE}/profiles/{PID}/resume/rollback", json={"version_id": v2_row["id"]})
assert r.status_code == 200
assert r.json()["resume"]["projects"][0]["bullets"][0]["text"] == sample["projects"][0]["bullets"][0]["text"]
print("4. 版本列表 + 回滚到 v1 OK")

bad = json.loads(json.dumps(sample))
bad["projects"][0]["bullets"][1]["id"] = bad["projects"][0]["bullets"][0]["id"]
r = c.post(f"{BASE}/profiles/{PID}/resume/import", json=bad)
assert r.status_code == 422, r.text
detail = r.json()["detail"]
assert any("projects[0].bullets[1].id" in str(d.get("loc", "")) + d.get("msg", "") for d in detail), detail
print("5. 重复 ID 校验报错精确到字段 OK:", detail[0]["msg"])

bad2 = json.loads(json.dumps(sample))
del bad2["basics"]["name"]
r = c.post(f"{BASE}/profiles/{PID}/resume/import", json=bad2)
assert r.status_code == 422
assert any("basics" in str(d.get("loc", "")) and "name" in str(d.get("loc", "")) for d in r.json()["detail"])
print("6. 缺字段校验报错精确到字段 OK")

r = c.get(f"{BASE}/profiles")
assert any(p["id"] == PID for p in r.json())
print("7. 档案列表 OK")

print("\nD1 验收全部通过 ✓")