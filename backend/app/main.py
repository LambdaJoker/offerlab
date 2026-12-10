import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.backup import router as backup_router
from app.api.custom_resources import router as custom_resources_router
from app.api.exam import router as exam_router
from app.api.debrief import router as debrief_router
from app.api.generate import router as generate_router
from app.api.grill import router as grill_router
from app.api.interview import router as interview_router
from app.api.llm import router as llm_router
from app.api.loop import router as loop_router
from app.api.overview import router as overview_router
from app.api.portfolio import router as portfolio_router
from app.api.profiles import resume_parse_router, router as profiles_router
from app.api.radar import router as radar_router
from app.api.resources import router as resources_router
from app.api.tracks import automation_router, router as tracks_router
from app.automation.jd_scheduler import jd_scheduler_loop
from app.core.config import BASE_DIR, settings
from app.db import SessionLocal, init_db
from app.llm.client import init_llm_config


@asynccontextmanager
async def lifespan(app: FastAPI):
    (BASE_DIR / "data").mkdir(exist_ok=True)
    await init_db()
    await init_llm_config(SessionLocal)
    scheduler = asyncio.create_task(jd_scheduler_loop(SessionLocal))
    try:
        yield
    finally:
        scheduler.cancel()
        try:
            await scheduler
        except asyncio.CancelledError:
            pass


app = FastAPI(title="OfferLab API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


app.include_router(profiles_router)
app.include_router(resume_parse_router)
app.include_router(overview_router)
app.include_router(llm_router)
app.include_router(exam_router)
app.include_router(grill_router)
app.include_router(resources_router)
app.include_router(custom_resources_router)
app.include_router(backup_router)
app.include_router(loop_router)
app.include_router(radar_router)
app.include_router(interview_router)
app.include_router(portfolio_router)
app.include_router(debrief_router)
app.include_router(generate_router)
app.include_router(tracks_router)
app.include_router(automation_router)


@app.get("/api/health")
async def health():
    return {"status": "ok", "service": "offerlab"}