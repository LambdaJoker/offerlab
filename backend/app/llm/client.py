"""OpenAI 兼容大模型客户端（支持网页设置热切换百炼 / DeepSeek / Kimi / GLM / SiliconFlow / Ollama，无 Key 自动回退确定性 mock）。"""
import asyncio
from collections.abc import AsyncIterator, Callable
import json
import re
import time
from typing import Any
from urllib.parse import urlsplit

from openai import AsyncOpenAI, AuthenticationError, BadRequestError, PermissionDeniedError

from app.core.config import settings

_client: AsyncOpenAI | None = None
_client_sig: tuple[str, str] | None = None
_override: dict[str, Any] = {}

CONNECT_TIMEOUT = 30.0
REQUEST_TIMEOUT = 90.0
MAX_ATTEMPTS = 3
LLM_CONFIG_KEY = "llm_config"

LLM_PRESETS: list[dict[str, str]] = [
    {
        "id": "dashscope",
        "name": "阿里百炼 DashScope",
        "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "model_chat": "qwen-plus",
        "model_report": "qwen-max",
        "model_vision": "qwen-vl-plus",
        "hint": "百炼控制台 → API-KEY 管理",
    },
    {
        "id": "deepseek",
        "name": "DeepSeek",
        "base_url": "https://api.deepseek.com/v1",
        "model_chat": "deepseek-chat",
        "model_report": "deepseek-chat",
        "model_vision": "",
        "hint": "DeepSeek 开放平台 → API keys",
    },
    {
        "id": "moonshot",
        "name": "Moonshot Kimi",
        "base_url": "https://api.moonshot.cn/v1",
        "model_chat": "moonshot-v1-8k",
        "model_report": "moonshot-v1-32k",
        "model_vision": "moonshot-v1-8k-vision-preview",
        "hint": "Moonshot 开放平台 → API Key 管理",
    },
    {
        "id": "zhipu",
        "name": "智谱 GLM",
        "base_url": "https://open.bigmodel.cn/api/paas/v4",
        "model_chat": "glm-4-flash",
        "model_report": "glm-4-plus",
        "model_vision": "glm-4v-flash",
        "hint": "智谱开放平台 → API Keys",
    },
    {
        "id": "siliconflow",
        "name": "SiliconFlow 硅基流动",
        "base_url": "https://api.siliconflow.cn/v1",
        "model_chat": "Qwen/Qwen2.5-7B-Instruct",
        "model_report": "Qwen/Qwen2.5-72B-Instruct",
        "model_vision": "Qwen/Qwen2-VL-72B-Instruct",
        "hint": "SiliconFlow 控制台 → API 密钥",
    },
    {
        "id": "openai",
        "name": "OpenAI",
        "base_url": "https://api.openai.com/v1",
        "model_chat": "gpt-4o-mini",
        "model_report": "gpt-4o",
        "model_vision": "gpt-4o-mini",
        "hint": "OpenAI Platform → API keys",
    },
    {
        "id": "ollama",
        "name": "Ollama 本地模型（免 Key）",
        "base_url": "http://127.0.0.1:11434/v1",
        "model_chat": "qwen2.5:7b",
        "model_report": "qwen2.5:7b",
        "model_vision": "llava",
        "hint": "需本机已启动 ollama serve，密钥可留空",
    },
    {
        "id": "custom",
        "name": "自定义（OpenAI 兼容）",
        "base_url": "",
        "model_chat": "",
        "model_report": "",
        "model_vision": "",
        "hint": "任何兼容 /chat/completions 的服务",
    },
]


def _is_local_endpoint(base_url: str) -> bool:
    host = (urlsplit((base_url or "").strip()).hostname or "").lower()
    return host in ("localhost", "127.0.0.1", "::1")


def set_llm_override(cfg: dict[str, Any] | None) -> None:
    global _override, _client, _client_sig
    _override = dict(cfg or {})
    _client = None
    _client_sig = None


def get_llm_override() -> dict[str, Any]:
    return dict(_override)


async def init_llm_config(session_factory) -> None:
    from app.models import AppConfig

    async with session_factory() as db:
        row = await db.get(AppConfig, LLM_CONFIG_KEY)
        if row and isinstance(row.value_json, dict):
            set_llm_override(row.value_json)


def effective_cfg() -> dict[str, str]:
    ov = _override
    ov_base = str(ov.get("base_url") or "").strip().rstrip("/")
    ov_key = str(ov.get("api_key") or "").strip()
    ov_chat = str(ov.get("model_chat") or "").strip()
    if ov.get("enabled") and ov_base and ov_chat and (ov_key or _is_local_endpoint(ov_base)):
        return {
            "source": "ui",
            "base_url": ov_base,
            "api_key": ov_key or "ollama",
            "model_chat": ov_chat,
            "model_report": str(ov.get("model_report") or ov_chat).strip() or ov_chat,
            "model_vision": str(ov.get("model_vision") or "").strip(),
        }
    if settings.dashscope_api_key:
        return {
            "source": "env",
            "base_url": settings.dashscope_base_url.rstrip("/"),
            "api_key": settings.dashscope_api_key,
            "model_chat": settings.model_chat,
            "model_report": settings.model_report,
            "model_vision": "qwen-vl-plus",
        }
    return {
        "source": "mock",
        "base_url": settings.dashscope_base_url.rstrip("/"),
        "api_key": "",
        "model_chat": settings.model_chat,
        "model_report": settings.model_report,
        "model_vision": "",
    }


def is_mock() -> bool:
    return effective_cfg()["source"] == "mock"


def has_vision() -> bool:
    cfg = effective_cfg()
    return cfg["source"] != "mock" and bool(cfg["model_vision"])


def _resolve_model(requested: str | None, role: str = "chat") -> str:
    cfg = effective_cfg()
    if role == "vision":
        return cfg["model_vision"] or cfg["model_chat"]
    if requested == settings.model_report or role == "report":
        return cfg["model_report"]
    if requested and requested != settings.model_chat:
        return requested
    return cfg["model_chat"]


def get_client() -> AsyncOpenAI:
    global _client, _client_sig
    cfg = effective_cfg()
    sig = (cfg["base_url"], cfg["api_key"] or "mock")
    if _client is None or _client_sig != sig:
        _client = AsyncOpenAI(
            api_key=sig[1],
            base_url=sig[0],
            timeout=REQUEST_TIMEOUT,
            max_retries=0,
        )
        _client_sig = sig
    return _client


def _fatal(exc: Exception) -> bool:
    return isinstance(exc, (AuthenticationError, PermissionDeniedError))


def _friendly(exc: Exception) -> RuntimeError:
    if _fatal(exc):
        return RuntimeError("模型密钥无效或无权限，请在「设置 → 模型服务」或 backend/app/.env 检查 API Key。")
    if isinstance(exc, asyncio.TimeoutError):
        return RuntimeError("模型响应超时，请稍后重试。")
    return RuntimeError(f"模型调用失败：{exc}")


async def _with_retry(coro_factory: Callable[[], Any], what: str) -> Any:
    last: Exception | None = None
    for attempt in range(MAX_ATTEMPTS):
        try:
            return await asyncio.wait_for(
                coro_factory(),
                timeout=CONNECT_TIMEOUT if what == "stream" else REQUEST_TIMEOUT,
            )
        except Exception as exc:  # noqa: BLE001
            if _fatal(exc):
                raise _friendly(exc) from exc
            last = exc
            if attempt < MAX_ATTEMPTS - 1:
                await asyncio.sleep(0.8 * (attempt + 1))
    raise _friendly(last or RuntimeError("未知错误"))


def _extract_json_obj(raw: str) -> Any:
    text = (raw or "").strip()
    fenced = re.search(r"```(?:json)?\s*([\s\S]*?)```", text)
    if fenced:
        text = fenced.group(1).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start = text.find("{")
        end = text.rfind("}")
        if start >= 0 and end > start:
            return json.loads(text[start : end + 1])
        raise


async def stream_chat(
    messages: list[dict],
    model: str | None = None,
    temperature: float = 0.7,
    mock_text: str | None = None,
) -> AsyncIterator[str]:
    """流式对话，逐 token yield。mock 模式把 mock_text 切块吐出。"""
    if is_mock():
        text = mock_text or "你好，我是 OfferLab 面试官（mock 模式）。在设置页配置模型密钥后切换真实大模型。"
        for i in range(0, len(text), 6):
            yield text[i : i + 6]
            await asyncio.sleep(0.02)
        return

    target_model = _resolve_model(model, "chat")
    stream = await _with_retry(
        lambda: get_client().chat.completions.create(
            model=target_model,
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
    except Exception as exc:  # noqa: BLE001
        raise _friendly(exc) from exc


async def json_chat(
    messages: list[dict],
    model: str | None = None,
    temperature: float = 0.2,
    mock_factory: Callable[[], Any] | None = None,
    retries: int = 1,
) -> Any:
    """强制 JSON 输出。若服务商不支持 response_format=json_object 自动降级为普通请求并剥离代码块。"""
    if is_mock():
        return {} if mock_factory is None else mock_factory()

    target_model = _resolve_model(model, "report")
    use_json_fmt = True
    last_err: Exception | None = None
    for _ in range(retries + 1):
        try:
            kwargs: dict[str, Any] = {
                "model": target_model,
                "messages": messages,
                "temperature": temperature,
            }
            if use_json_fmt:
                kwargs["response_format"] = {"type": "json_object"}
            resp = await _with_retry(
                lambda: get_client().chat.completions.create(**kwargs),
                "json",
            )
        except RuntimeError as e:
            if use_json_fmt and ("response_format" in str(e) or "json_object" in str(e) or "400" in str(e)):
                use_json_fmt = False
                resp = await _with_retry(
                    lambda: get_client().chat.completions.create(
                        model=target_model,
                        messages=messages,
                        temperature=temperature,
                    ),
                    "json",
                )
            else:
                raise
        raw = resp.choices[0].message.content or ""
        try:
            return _extract_json_obj(raw)
        except json.JSONDecodeError as e:
            last_err = e
    raise RuntimeError(f"LLM JSON 解析失败: {last_err}")


async def vision_json_chat(system_prompt: str, user_prompt: str, image_data_urls: list[str]) -> dict:
    """调用多模态视觉模型识别图片简历或扫描版 PDF 页面并输出结构化 JSON。"""
    cfg = effective_cfg()
    if cfg["source"] == "mock":
        raise RuntimeError("当前处于离线演示（mock）模式，识别图片/扫描件简历需先在「设置 → 模型服务」配置支持视觉的模型（如 qwen-vl-plus / gpt-4o-mini / glm-4v-flash）。")
    vmodel = cfg["model_vision"] or cfg["model_chat"]
    content: list[dict[str, Any]] = [{"type": "text", "text": user_prompt}]
    for url in image_data_urls[:3]:
        content.append({"type": "image_url", "image_url": {"url": url}})
    try:
        resp = await _with_retry(
            lambda: get_client().chat.completions.create(
                model=vmodel,
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": content},
                ],
                temperature=0.1,
            ),
            "vision",
        )
    except BadRequestError as e:
        raise RuntimeError(f"当前视觉模型（{vmodel}）不支持图片输入：{e}") from e
    raw = resp.choices[0].message.content or ""
    return _extract_json_obj(raw)


async def test_llm_connection(base_url: str, api_key: str, model: str) -> dict[str, Any]:
    clean_base = (base_url or "").strip().rstrip("/")
    clean_model = (model or "").strip()
    clean_key = (api_key or "").strip()
    if not clean_base or not clean_model:
        raise ValueError("请先填写接口地址（Base URL）与模型名称")
    if not clean_key and not _is_local_endpoint(clean_base):
        raise ValueError("请填写 API Key（仅本地 Ollama 等 127.0.0.1 服务可免填）")
    tmp = AsyncOpenAI(api_key=clean_key or "ollama", base_url=clean_base, timeout=20.0, max_retries=0)
    t0 = time.perf_counter()
    try:
        resp = await tmp.chat.completions.create(
            model=clean_model,
            messages=[{"role": "user", "content": "请仅回复 OK 两个字母。"}],
            max_tokens=16,
            temperature=0,
        )
    except Exception as exc:  # noqa: BLE001
        raise _friendly(exc) from exc
    ms = round((time.perf_counter() - t0) * 1000)
    reply = (resp.choices[0].message.content or "").strip()[:60]
    return {"ok": True, "model": clean_model, "reply": reply or "OK", "latency_ms": ms}


async def list_remote_models(base_url: str, api_key: str) -> list[str]:
    clean_base = (base_url or "").strip().rstrip("/")
    clean_key = (api_key or "").strip()
    if not clean_base:
        raise ValueError("请先填写接口地址（Base URL）")
    if not clean_key and not _is_local_endpoint(clean_base):
        raise ValueError("请先填写 API Key 再拉取模型列表")
    tmp = AsyncOpenAI(api_key=clean_key or "ollama", base_url=clean_base, timeout=15.0, max_retries=0)
    try:
        res = await tmp.models.list()
    except Exception as exc:  # noqa: BLE001
        raise _friendly(exc) from exc
    ids = sorted({m.id for m in (res.data or []) if getattr(m, "id", None)})
    if not ids:
        raise ValueError("服务商返回空模型列表，请手动填写模型名")
    return ids
