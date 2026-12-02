"""百炼 Qwen 客户端（OpenAI 兼容）。无 key 时自动进入确定性 mock 模式，供开发/演示兜底。"""
import asyncio
import json
from collections.abc import AsyncIterator, Callable
from typing import Any

from openai import AsyncOpenAI

from app.core.config import settings

_client: AsyncOpenAI | None = None


def is_mock() -> bool:
    return not settings.dashscope_api_key


def get_client() -> AsyncOpenAI:
    global _client
    if _client is None:
        _client = AsyncOpenAI(
            api_key=settings.dashscope_api_key or "mock",
            base_url=settings.dashscope_base_url,
        )
    return _client


async def stream_chat(
    messages: list[dict],
    model: str | None = None,
    temperature: float = 0.7,
    mock_text: str | None = None,
) -> AsyncIterator[str]:
    """流式对话，逐 token yield。mock 模式把 mock_text 切块吐出。"""
    if is_mock():
        text = mock_text or "你好，我是 OfferLab 面试官（mock 模式）。配置 DASHSCOPE_API_KEY 后切换真实模型。"
        for i in range(0, len(text), 6):
            yield text[i : i + 6]
            await asyncio.sleep(0.02)
        return

    stream = await get_client().chat.completions.create(
        model=model or settings.model_chat,
        messages=messages,
        temperature=temperature,
        stream=True,
    )
    async for chunk in stream:
        delta = chunk.choices[0].delta.content if chunk.choices else None
        if delta:
            yield delta


async def json_chat(
    messages: list[dict],
    model: str | None = None,
    temperature: float = 0.2,
    mock_factory: Callable[[], Any] | None = None,
    retries: int = 1,
) -> Any:
    """强制 JSON 输出。真实模式解析失败重试 retries 次；mock 模式调用 mock_factory。"""
    if is_mock():
        if mock_factory is None:
            return {}
        return mock_factory()

    last_err: Exception | None = None
    for _ in range(retries + 1):
        resp = await get_client().chat.completions.create(
            model=model or settings.model_report,
            messages=messages,
            temperature=temperature,
            response_format={"type": "json_object"},
        )
        raw = resp.choices[0].message.content or ""
        try:
            return json.loads(raw)
        except json.JSONDecodeError as e:
            last_err = e
            messages = messages + [
                {"role": "assistant", "content": raw},
                {"role": "user", "content": "上次输出不是合法 JSON，请只输出合法 JSON 对象，不要任何解释。"},
            ]
    raise ValueError(f"模型 JSON 输出解析失败: {last_err}")