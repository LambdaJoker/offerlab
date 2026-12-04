"""百炼 Qwen 客户端（OpenAI 兼容）。无 key 时自动进入确定性 mock 模式，供开发/演示兜底。"""
import asyncio
import json
from collections.abc import AsyncIterator, Callable
from typing import Any

from openai import AsyncOpenAI, AuthenticationError, PermissionDeniedError

from app.core.config import settings

_client: AsyncOpenAI | None = None

CONNECT_TIMEOUT = 30.0  # 建连 + 首包超时（秒）
REQUEST_TIMEOUT = 90.0  # 单次请求总超时（秒）
MAX_ATTEMPTS = 3  # 瞬时错误最多尝试次数


def is_mock() -> bool:
    return not settings.dashscope_api_key


def get_client() -> AsyncOpenAI:
    global _client
    if _client is None:
        _client = AsyncOpenAI(
            api_key=settings.dashscope_api_key or "mock",
            base_url=settings.dashscope_base_url,
            timeout=REQUEST_TIMEOUT,
            max_retries=0,  # 重试由本模块统一控制，避免叠加
        )
    return _client


def _fatal(exc: Exception) -> bool:
    """鉴权/权限类错误重试无意义，直接失败。"""
    return isinstance(exc, (AuthenticationError, PermissionDeniedError))


def _friendly(exc: Exception) -> RuntimeError:
    if _fatal(exc):
        return RuntimeError("模型密钥无效或无权限，请检查 backend/app/.env 里的 DASHSCOPE_API_KEY。")
    if isinstance(exc, asyncio.TimeoutError):
        return RuntimeError("模型响应超时，请稍后重试。")
    return RuntimeError(f"模型调用失败：{exc}")


async def _with_retry(coro_factory: Callable[[], Any], what: str) -> Any:
    last: Exception | None = None
    for attempt in range(MAX_ATTEMPTS):
        try:
            return await asyncio.wait_for(coro_factory(), timeout=CONNECT_TIMEOUT if what == "stream" else REQUEST_TIMEOUT)
        except Exception as exc:  # noqa: BLE001 - 统一兜底成可读错误
            if _fatal(exc):
                raise _friendly(exc) from exc
            last = exc
            if attempt < MAX_ATTEMPTS - 1:
                await asyncio.sleep(0.8 * (attempt + 1))
    raise _friendly(last or RuntimeError("未知错误"))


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

    stream = await _with_retry(
        lambda: get_client().chat.completions.create(
            model=model or settings.model_chat,
            messages=messages,
            temperature=temperature,
            stream=True,
        ),
        "stream",
    )
    try:
        async for chunk in stream:
            delta = chunk.choices[0].delta.content if chunk.choices else None
            if delta:
                yield delta
    except Exception as exc:  # noqa: BLE001 - 流中途断开时给出可读错误
        raise _friendly(exc) from exc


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
        resp = await _with_retry(
            lambda: get_client().chat.completions.create(
                model=model or settings.model_report,
                messages=messages,
                temperature=temperature,
                response_format={"type": "json_object"},
            ),
            "json",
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