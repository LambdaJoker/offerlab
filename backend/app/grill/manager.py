import asyncio
from collections.abc import AsyncIterator

_queues: dict[str, asyncio.Queue] = {}


def get_queue(session_id: str) -> asyncio.Queue:
    if session_id not in _queues:
        _queues[session_id] = asyncio.Queue()
    return _queues[session_id]


def push(session_id: str, event: str, data: dict) -> None:
    get_queue(session_id).put_nowait({"event": event, "data": data})


async def subscribe(session_id: str) -> AsyncIterator[dict]:
    q = get_queue(session_id)
    while True:
        try:
            item = await asyncio.wait_for(q.get(), timeout=15)
        except asyncio.TimeoutError:
            yield {"event": "ping", "data": {}}
            continue
        yield item
        if item["event"] == "session_end":
            break


def drop(session_id: str) -> None:
    _queues.pop(session_id, None)