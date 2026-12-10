import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sse_starlette.sse import EventSourceResponse

from app.core.config import settings
from app.db import get_session
from app.llm.client import (
    LLM_CONFIG_KEY,
    LLM_PRESETS,
    effective_cfg,
    get_llm_override,
    has_vision,
    is_mock,
    list_remote_models,
    set_llm_override,
    stream_chat,
    test_llm_connection,
)
from app.models import AppConfig

router = APIRouter(prefix="/api/llm", tags=["llm"])


class LlmConfigIn(BaseModel):
    enabled: bool = True
    provider_id: str = "dashscope"
    base_url: str = "https://dashscope.aliyuncs.com/compatible-mode/v1"
    api_key: str | None = None
    model_chat: str = "qwen-plus"
    model_report: str = "qwen-max"
    model_vision: str = "qwen-vl-plus"


class LlmProbeIn(BaseModel):
    base_url: str = ""
    api_key: str | None = None
    model_chat: str = ""


def _masked_config() -> dict:
    ov = get_llm_override()
    eff = effective_cfg()
    default_preset = LLM_PRESETS[0]
    return {
        "enabled": bool(ov.get("enabled", False)),
        "provider_id": str(ov.get("provider_id") or "dashscope"),
        "base_url": str(ov.get("base_url") or settings.dashscope_base_url or default_preset["base_url"]),
        "model_chat": str(ov.get("model_chat") or settings.model_chat or default_preset["model_chat"]),
        "model_report": str(ov.get("model_report") or settings.model_report or default_preset["model_report"]),
        "model_vision": str(ov.get("model_vision") if "model_vision" in ov else default_preset["model_vision"]),
        "has_api_key": bool(str(ov.get("api_key") or "").strip()),
        "env_has_key": bool(settings.dashscope_api_key),
        "active_source": eff["source"],
        "active_model": eff["model_chat"],
        "has_vision": has_vision(),
        "presets": LLM_PRESETS,
    }


@router.get("/status")
async def llm_status():
    eff = effective_cfg()
    return {
        "mode": "mock" if is_mock() else "real",
        "source": eff["source"],
        "model": eff["model_chat"],
        "model_report": eff["model_report"],
        "model_vision": eff["model_vision"],
        "has_vision": has_vision(),
        "base_url": eff["base_url"],
    }


@router.get("/config")
async def get_config():
    return _masked_config()


@router.put("/config")
async def put_config(body: LlmConfigIn, db: AsyncSession = Depends(get_session)):
    cur = get_llm_override()
    next_cfg = {
        "enabled": body.enabled,
        "provider_id": body.provider_id.strip() or "custom",
        "base_url": body.base_url.strip().rstrip("/"),
        "model_chat": body.model_chat.strip(),
        "model_report": (body.model_report.strip() or body.model_chat.strip()),
        "model_vision": body.model_vision.strip(),
        "api_key": cur.get("api_key", ""),
    }
    if body.api_key is not None:
        if body.api_key == "":
            next_cfg["api_key"] = ""
        elif body.api_key.strip():
            next_cfg["api_key"] = body.api_key.strip()

    row = await db.get(AppConfig, LLM_CONFIG_KEY)
    if row is None:
        row = AppConfig(key=LLM_CONFIG_KEY, value_json=next_cfg)
        db.add(row)
    else:
        row.value_json = next_cfg
    await db.commit()
    set_llm_override(next_cfg)
    return _masked_config()


@router.post("/test")
async def test_config(body: LlmProbeIn):
    cur = get_llm_override()
    eff = effective_cfg()
    key = (
        body.api_key.strip()
        if (body.api_key is not None and body.api_key.strip())
        else str(cur.get("api_key") or (settings.dashscope_api_key if body.base_url.rstrip("/") == settings.dashscope_base_url.rstrip("/") else "") or "")
    )
    base_url = body.base_url.strip() or eff["base_url"]
    model = body.model_chat.strip() or eff["model_chat"]
    try:
        return await test_llm_connection(base_url, key, model)
    except (ValueError, RuntimeError) as e:
        raise HTTPException(400, str(e)) from e


@router.post("/models")
async def fetch_models(body: LlmProbeIn):
    cur = get_llm_override()
    key = (
        body.api_key.strip()
        if (body.api_key is not None and body.api_key.strip())
        else str(cur.get("api_key") or (settings.dashscope_api_key if body.base_url.rstrip("/") == settings.dashscope_base_url.rstrip("/") else "") or "")
    )
    try:
        models = await list_remote_models(body.base_url, key)
        return {"models": models}
    except (ValueError, RuntimeError) as e:
        raise HTTPException(400, str(e)) from e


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
