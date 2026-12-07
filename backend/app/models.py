from datetime import datetime, timezone

from sqlalchemy import JSON, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Profile(Base):
    __tablename__ = "profiles"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    target_role: Mapped[str] = mapped_column(String(120), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Resume(Base):
    __tablename__ = "resumes"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    profile_id: Mapped[str] = mapped_column(ForeignKey("profiles.id"), index=True)
    json: Mapped[dict] = mapped_column(JSON)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class JdTarget(Base):
    __tablename__ = "jd_targets"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    profile_id: Mapped[str] = mapped_column(ForeignKey("profiles.id"), index=True)
    raw_text: Mapped[str] = mapped_column(Text)
    structured_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ExamPoint(Base):
    __tablename__ = "exam_points"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    resume_item_id: Mapped[str] = mapped_column(String(64), index=True)
    session_id: Mapped[str] = mapped_column(ForeignKey("grill_sessions.id"), index=True)
    points_json: Mapped[dict] = mapped_column(JSON)


class GrillSession(Base):
    __tablename__ = "grill_sessions"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    profile_id: Mapped[str] = mapped_column(ForeignKey("profiles.id"), index=True)
    jd_id: Mapped[str | None] = mapped_column(ForeignKey("jd_targets.id"), nullable=True)
    difficulty: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(20), default="briefing")
    state_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    report_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class GrillTurn(Base):
    __tablename__ = "grill_turns"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    session_id: Mapped[str] = mapped_column(ForeignKey("grill_sessions.id"), index=True)
    turn_no: Mapped[int] = mapped_column(Integer)
    target_item_id: Mapped[str] = mapped_column(String(64))
    question: Mapped[str] = mapped_column(Text)
    answer: Mapped[str | None] = mapped_column(Text, nullable=True)
    verdict_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)


class SkillGraph(Base):
    __tablename__ = "skill_graph"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    profile_id: Mapped[str] = mapped_column(ForeignKey("profiles.id"), index=True)
    skill_id: Mapped[str] = mapped_column(String(64))
    claimed: Mapped[str] = mapped_column(String(20), default="")
    verified: Mapped[str] = mapped_column(String(20), default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Resource(Base):
    __tablename__ = "resources"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    url: Mapped[str] = mapped_column(String(500))
    type: Mapped[str] = mapped_column(String(20))
    skill_tags: Mapped[list] = mapped_column(JSON, default=list)
    quality_tier: Mapped[str] = mapped_column(String(10), default="A")
    est_hours: Mapped[float] = mapped_column(Float, default=1.0)
    platform: Mapped[str] = mapped_column(String(20), default="docs", server_default="docs")
    lang: Mapped[str] = mapped_column(String(8), default="zh", server_default="zh")
    author: Mapped[str] = mapped_column(String(80), default="", server_default="")
    episodes: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    origin: Mapped[str] = mapped_column(String(20), default="curated", server_default="curated")


class CustomResource(Base):
    """用户自己添加的课程：与精选库分开存放，不参与精选库 upsert，也不参与零幻觉校验。"""

    __tablename__ = "custom_resources"

    is_custom = True  # 供 resource_dto 识别，非数据库列

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    url: Mapped[str] = mapped_column(String(500))
    type: Mapped[str] = mapped_column(String(20), default="video", server_default="video")
    skill_tags: Mapped[list] = mapped_column(JSON, default=list)
    quality_tier: Mapped[str] = mapped_column(String(10), default="custom", server_default="custom")
    est_hours: Mapped[float] = mapped_column(Float, default=1.0, server_default="1.0")
    platform: Mapped[str] = mapped_column(String(20), default="custom", server_default="custom")
    lang: Mapped[str] = mapped_column(String(8), default="zh", server_default="zh")
    author: Mapped[str] = mapped_column(String(80), default="", server_default="")
    note: Mapped[str] = mapped_column(Text, default="", server_default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class GapItem(Base):
    __tablename__ = "gap_items"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    profile_id: Mapped[str] = mapped_column(ForeignKey("profiles.id"), index=True)
    skill_id: Mapped[str] = mapped_column(String(64))
    source_session_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="open")
    resource_ids: Mapped[list] = mapped_column(JSON, default=list)


class Application(Base):
    __tablename__ = "applications"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    profile_id: Mapped[str] = mapped_column(ForeignKey("profiles.id"), index=True)
    jd_id: Mapped[str] = mapped_column(ForeignKey("jd_targets.id"))
    stage: Mapped[str] = mapped_column(String(20), default="want")
    note: Mapped[str] = mapped_column(Text, default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class QuestionBank(Base):
    __tablename__ = "question_bank"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    role_tag: Mapped[str] = mapped_column(String(40), index=True)
    stage: Mapped[str] = mapped_column(String(30))
    difficulty: Mapped[str] = mapped_column(String(20), default="mid")
    question: Mapped[str] = mapped_column(Text)
    point_tags: Mapped[list] = mapped_column(JSON, default=list)


class InterviewSession(Base):
    __tablename__ = "interview_sessions"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    profile_id: Mapped[str] = mapped_column(ForeignKey("profiles.id"), index=True)
    jd_id: Mapped[str | None] = mapped_column(ForeignKey("jd_targets.id"), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="opening")
    stage_state: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    report_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PortfolioProject(Base):
    __tablename__ = "portfolio_projects"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    difficulty: Mapped[str] = mapped_column(String(20))
    est_days: Mapped[int] = mapped_column(Integer, default=7)
    covers_skills: Mapped[list] = mapped_column(JSON, default=list)
    acceptance: Mapped[str] = mapped_column(Text, default="")
    tutorial_resource_ids: Mapped[list] = mapped_column(JSON, default=list)


class DebriefItem(Base):
    __tablename__ = "debrief_items"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    profile_id: Mapped[str] = mapped_column(ForeignKey("profiles.id"), index=True)
    question: Mapped[str] = mapped_column(Text)
    answer: Mapped[str] = mapped_column(Text, default="")
    company: Mapped[str] = mapped_column(String(120), default="")
    tags: Mapped[list] = mapped_column(JSON, default=list)
    resource_ids: Mapped[list] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String(20), default="open")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class JdPool(Base):
    """全网抓取池：仅存公开 API 返回的岗位，全局共享，采纳后才进入个人雷达。"""

    __tablename__ = "jd_pool"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    source: Mapped[str] = mapped_column(String(20), index=True)
    source_url: Mapped[str] = mapped_column(String(500), unique=True)
    company: Mapped[str] = mapped_column(String(160), default="")
    title: Mapped[str] = mapped_column(String(200))
    location: Mapped[str] = mapped_column(String(120), default="")
    salary: Mapped[str] = mapped_column(String(80), default="")
    tags: Mapped[list] = mapped_column(JSON, default=list)
    raw_text: Mapped[str] = mapped_column(Text, default="")
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class InterviewTrack(Base):
    """面试台账：一行一家公司，rounds 记录每一轮的时间/状态/备注。"""

    __tablename__ = "interview_tracks"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    profile_id: Mapped[str] = mapped_column(ForeignKey("profiles.id"), index=True)
    company: Mapped[str] = mapped_column(String(120))
    role: Mapped[str] = mapped_column(String(120), default="")
    channel: Mapped[str] = mapped_column(String(40), default="")
    applied_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    rounds: Mapped[list] = mapped_column(JSON, default=list)
    result: Mapped[str] = mapped_column(String(20), default="ongoing")
    note: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class AppConfig(Base):
    """本地应用自动化配置（如邮箱 IMAP 同步、JD 定时巡检开关）：仅留本机，不随备份导出。"""

    __tablename__ = "app_configs"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value_json: Mapped[dict] = mapped_column(JSON, default=dict)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)