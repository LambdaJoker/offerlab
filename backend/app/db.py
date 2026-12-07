from collections.abc import AsyncIterator

from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.core.config import settings

engine = create_async_engine(settings.database_url)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)

if settings.database_url.startswith("sqlite"):
    @event.listens_for(engine.sync_engine, "connect")
    def _sqlite_pragmas(dbapi_conn, _record) -> None:
        """SQLite 默认的 rollback journal 会让「读写互斥」：拷打流式写库时，别的请求读会被挡住甚至报 locked。

        WAL 让读不阻塞写、写不阻塞读；busy_timeout 再兜一层，写冲突时等 5 秒而不是立刻抛错。
        """
        cursor = dbapi_conn.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA busy_timeout=5000")
        cursor.close()


class Base(DeclarativeBase):
    pass


async def get_session() -> AsyncIterator[AsyncSession]:
    async with SessionLocal() as session:
        yield session


async def init_db() -> None:
    from app import models  # noqa: F401  确保所有表注册到 Base.metadata

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.run_sync(_add_missing_columns)
    await seed_resources()
    await seed_question_bank()
    await seed_portfolio()
    await seed_tracks()


def _add_missing_columns(conn) -> None:
    """SQLite 无迁移工具：给已存在的表补上新增列（带 server_default）。"""
    from sqlalchemy import inspect, text

    insp = inspect(conn)
    for table in Base.metadata.sorted_tables:
        if not insp.has_table(table.name):
            continue
        have = {c["name"] for c in insp.get_columns(table.name)}
        for col in table.columns:
            if col.name in have:
                continue
            ddl = f"ALTER TABLE {table.name} ADD COLUMN {col.name} {col.type.compile(conn.dialect)}"
            if col.server_default is not None:
                ddl += f" DEFAULT '{col.server_default.arg}'"
            conn.execute(text(ddl))


async def seed_resources() -> None:
    import json
    from pathlib import Path

    from sqlalchemy import select

    from app.models import Resource

    path = Path(__file__).parent / "data" / "resources.json"
    rows = json.loads(path.read_text(encoding="utf-8"))
    async with SessionLocal() as session:
        existing = {r.id: r for r in (await session.scalars(select(Resource))).all()}
        changed = False
        keep = {r["id"] for r in rows}
        for rid, old in existing.items():
            if rid not in keep and getattr(old, "origin", "curated") == "curated":
                await session.delete(old)
                changed = True
        for r in rows:
            old = existing.get(r["id"])
            if old is None:
                session.add(Resource(**r))
                changed = True
            else:
                for k, v in r.items():
                    if getattr(old, k, None) != v:
                        setattr(old, k, v)
                        changed = True
        if changed:
            await session.commit()
        await refresh_gap_resources(session)


async def refresh_gap_resources(session) -> None:
    """资源库升级后，把拷打/模拟面试产生的缺口重新指向排序更优的课（自主选课不动）。"""
    from sqlalchemy import select

    from app.grill.gaps import gap_context, search_resources, tags_for_gap
    from app.models import GapItem

    gaps = (await session.scalars(select(GapItem).where(GapItem.status == "open"))).all()
    changed = False
    for g in gaps:
        if not g.source_session_id:
            continue
        text, missed, _ = await gap_context(session, g)
        ids = [r.id for r in await search_resources(session, tags_for_gap(g.skill_id, text, missed))]
        if ids and ids != g.resource_ids:
            g.resource_ids = ids
            changed = True
    if changed:
        await session.commit()


async def seed_question_bank() -> None:
    import json
    from pathlib import Path

    from sqlalchemy import func, select

    from app.models import QuestionBank

    path = Path(__file__).parent / "data" / "question_bank.json"
    rows = json.loads(path.read_text(encoding="utf-8"))
    async with SessionLocal() as session:
        count = await session.scalar(select(func.count()).select_from(QuestionBank))
        if count:
            return
        session.add_all([QuestionBank(**r) for r in rows])
        await session.commit()


async def seed_portfolio() -> None:
    import json
    from pathlib import Path

    from sqlalchemy import func, select

    from app.models import PortfolioProject

    path = Path(__file__).parent / "data" / "portfolio_projects.json"
    rows = json.loads(path.read_text(encoding="utf-8"))
    async with SessionLocal() as session:
        existing = set((await session.scalars(select(PortfolioProject.id))).all())
        new = [PortfolioProject(**r) for r in rows if r["id"] not in existing]
        if new:
            session.add_all(new)
            await session.commit()


async def seed_tracks() -> None:
    """演示档案预置面试台账；按档案名解析（演示档案重建后 ID 会变），已有记录的档案不覆盖。"""
    import json
    from datetime import datetime, timezone
    from pathlib import Path

    from sqlalchemy import select

    from app.models import InterviewTrack, Profile

    path = Path(__file__).parent / "data" / "interview_tracks.json"
    rows = json.loads(path.read_text(encoding="utf-8"))
    async with SessionLocal() as session:
        profiles = (await session.scalars(select(Profile))).all()
        by_name = {p.name: p.id for p in profiles}
        alive = {p.id for p in profiles}
        existing = {t.id: t for t in (await session.scalars(select(InterviewTrack))).all()}
        seeded = {t.profile_id for t in existing.values() if t.profile_id in alive}
        new = []
        changed = False
        for i, r in enumerate(rows):
            pid = by_name.get(r["profile_name"])
            if not pid or pid in seeded:
                continue
            tid = f"tr-seed-{i:02d}"
            old = existing.get(tid)
            if old is not None:
                if old.profile_id not in alive:
                    # 演示档案重建后 ID 会变：把遗留的种子台账挂回当前同名档案
                    old.profile_id = pid
                    changed = True
                continue
            new.append(InterviewTrack(
                id=tid, profile_id=pid, company=r["company"], role=r["role"],
                channel=r["channel"], result=r["result"], note=r["note"], rounds=r["rounds"],
                applied_at=datetime.fromisoformat(r["applied_at"]).replace(tzinfo=timezone.utc),
            ))
        if new:
            session.add_all(new)
        if new or changed:
            await session.commit()