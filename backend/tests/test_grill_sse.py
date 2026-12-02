"""验证 SSE 事件协议: phase/token/inner_os/verdict/session_end。"""
import asyncio
import json
import sys

import httpx

BASE = "http://localhost:8000/api"
PID = sys.argv[1]


async def main():
    async with httpx.AsyncClient(timeout=60, trust_env=False) as c:
        r = await c.post(f"{BASE}/grill/sessions", json={"profile_id": PID, "difficulty": "pressure"})
        sid = r.json()["session_id"]
        seen = []

        async def reader():
            async with c.stream("GET", f"{BASE}/grill/sessions/{sid}/stream") as resp:
                event = None
                async for line in resp.aiter_lines():
                    if line.startswith("event:"):
                        event = line.split(":", 1)[1].strip()
                    elif line.startswith("data:") and event:
                        seen.append(event)
                        if event == "session_end":
                            return

        task = asyncio.create_task(reader())
        await asyncio.sleep(0.5)
        for _ in range(12):
            r = await c.post(f"{BASE}/grill/sessions/{sid}/answer", json={"answer": "不知道。"})
            if r.json()["ended"]:
                break
            await asyncio.sleep(0.2)
        await asyncio.wait_for(task, timeout=20)

        for ev in ("phase", "token", "inner_os", "verdict", "session_end"):
            assert ev in seen, f"缺少事件 {ev}: {seen}"
        print("SSE 事件齐全:", {e: seen.count(e) for e in set(seen)})
        print("SSE 协议验收通过 ✓")


asyncio.run(main())