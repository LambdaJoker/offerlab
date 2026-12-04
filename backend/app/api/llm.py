import json

from fastapi import APIRouter
from sse_starlette.sse import EventSourceResponse

from app.core.config import settings
from app.llm.client import is_mock, stream_chat

router = APIRouter(prefix="/api/llm", tags=["llm"])


@router.get("/status")
async def llm_status():
    return {
        "mode": "mock" if is_mock() else "real",
        "model": settings.model_chat,
        "base_url": settings.dashscope_base_url,
    }


@router.get("/hello")
async def hello():
    async def gen():
        async for token in stream_chat(
            [{"role": "user", "content": "用一句话自我介绍。"}],
            mock_text="你好，我是 OfferLab 的 AI 面试官。你的简历，我来审。",
        ):
            yield {"event": "token", "data": json.dumps({"text": token}, ensure_ascii=False)}
        yield {"event": "done", "data": "{}"}

    return EventSourceResponse(gen())