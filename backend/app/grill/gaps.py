"""M2 闭环：击穿/存疑条目 → 补课缺口 → 精选资源（库外只给搜索关键词，绝不编造链接）。"""
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import GapItem, GrillSession, InterviewSession, Resource

_KEYWORD_TAGS = [
    (("rerank", "重排"), ["rerank", "rag"]),
    (("embedding", "向量", "嵌入"), ["embedding", "rag"]),
    (("milvus", "chroma", "faiss", "向量库", "向量数据库"), ["vector-db", "rag"]),
    (("rag", "检索", "召回", "知识库"), ["rag", "vector-db", "retrieval-eval"]),
    (("langchain", "langgraph"), ["langchain", "agent"]),
    (("agent", "tool", "工单", "路由"), ["agent", "tool-calling", "langchain"]),
    (("transformer", "注意力", "attention", "大模型", "llm", "qwen", "gpt", "幻觉"), ["llm", "transformer"]),
    (("深度学习", "神经网络", "pytorch", "微调", "lora", "训练"), ["dl", "pytorch", "llm"]),
    (("fastapi", "接口", "api", "后端"), ["fastapi", "python"]),
    (("异步", "asyncio", "协程", "并发"), ["async", "python"]),
    (("react", "前端", "tailwind"), ["react", "tailwind"]),
    (("typescript", "类型体操"), ["typescript"]),
    (("node", "npm"), ["node"]),
    (("固件", "rtos", "嵌入式", "ota", "stm32", "单片机"), ["rtos", "embedded", "cpp"]),
    (("c/c++", "cpp", "c++"), ["cpp"]),
    (("prompt", "提示"), ["prompt"]),
    (("postgres", "sql", "数据库", "mysql"), ["sql", "postgres", "mysql"]),
    (("redis", "缓存"), ["redis"]),
    (("docker", "部署", "容器", "k8s", "kubernetes"), ["docker", "k8s"]),
    (("kafka", "消息队列", "mq"), ["kafka", "system-design"]),
    (("分布式", "微服务", "高并发", "系统设计"), ["system-design", "microservice"]),
    (("算法", "leetcode", "刷题", "动态规划", "二叉树", "复杂度"), ["algo"]),
    (("tcp", "http", "三次握手", "计算机网络", "拥塞"), ["network"]),
    (("操作系统", "进程", "线程", "死锁", "内存管理", "虚拟内存"), ["os"]),
    (("linux", "shell", "命令行"), ["linux"]),
    (("git", "版本控制", "分支管理"), ["git"]),
    (("pytest", "单元测试", "测试"), ["pytest"]),
    (("简历", "量化"), ["resume"]),
    (("自我介绍", "star", "行为面"), ["behavioral", "star"]),
    (("谈薪", "薪资", "压价"), ["salary"]),
    (("面试", "八股"), ["interview"]),
]

_TIER_ORDER = {"A": 0, "B": 1, "C": 2}
_TYPE_ORDER = {"video": 0, "course": 1, "doc": 2, "practice": 3, "video-search": 4}


def resource_rank(r: Resource, tags: list[str] | None = None) -> tuple:
    """B站精品中文视频课优先；同平台内按缺口标签加权命中（首个标签=主诉，权重翻倍），
    补课时再优先 ≤12h 的专题/精讲课（大全套降权），最后按质量级别/类型/学时。"""
    bili = 0 if (r.platform == "bilibili" and r.type == "video") else 1
    rel = 0
    long_course = 0
    if tags:
        have = {t.lower() for t in r.skill_tags}
        n = len(tags)
        rel = -sum((n - i) * (2 if i == 0 else 1) for i, t in enumerate(tags) if t.lower() in have)
        long_course = 0 if r.est_hours <= 12 else 1
    return (bili, rel, long_course, _TIER_ORDER.get(r.quality_tier, 9), _TYPE_ORDER.get(r.type, 5), r.est_hours)


def tags_for_text(text: str) -> list[str]:
    low = text.lower()
    tags: list[str] = []
    for keys, t in _KEYWORD_TAGS:
        if any(k in low for k in keys):
            tags.extend(t)
    if not tags:
        tags = ["interview", "cs-basics"]
    seen = set()
    return [t for t in tags if not (t in seen or seen.add(t))]


_IV_STAGE_TAGS = {
    "iv-intro": ["star", "behavioral", "resume"],
    "iv-project": ["star", "resume", "behavioral"],
    "iv-tech": ["algo", "os", "network", "interview"],
    "iv-scenario": ["system-design", "microservice", "interview"],
    "iv-reverse": ["salary", "interview"],
}


def tags_for_gap(skill_id: str, text: str, missed: list[dict]) -> list[str]:
    """缺口标签：模拟面试环节先按环节语义定主诉，再叠加文本关键词（避免「技术基础」被推成谈薪课）。"""
    base = tags_for_text(text + " " + " ".join(p["q"] for p in missed))
    seen: set[str] = set()
    return [t for t in _IV_STAGE_TAGS.get(skill_id, []) + base if not (t in seen or seen.add(t))]


async def gap_context(db: AsyncSession, g: GapItem) -> tuple[str, list[dict], str]:
    """缺口的来源上下文 → (展示文本, 未命中要点, 结论)。拷打局取报告条目，模拟面试取环节点评，自主选课无来源。"""
    if not g.source_session_id:
        return f"自主选课 · {g.skill_id}", [], "manual"
    src = await db.get(GrillSession, g.source_session_id)
    if src and src.report_json:
        item = next((i for i in src.report_json["items"] if i["target"] == g.skill_id), None)
        if item:
            return item["text"], item["missed_points"], item["conclusion"]
    iv = await db.get(InterviewSession, g.source_session_id)
    if iv and iv.report_json:
        stage = next((s for s in iv.report_json.get("stages", []) if f"iv-{s['id']}" == g.skill_id), None)
        if stage:
            text = f"模拟面试 · {stage.get('label', '')}：{stage.get('comment', '')}"
            return text, [{"q": i} for i in stage.get("issues", [])], "interview"
    return g.skill_id, [], "doubt"


async def search_resources(db: AsyncSession, tags: list[str], limit: int = 3,
                           budget: float = 20.0) -> list[Resource]:
    """按标签加权排序取课：至少 1 门、最多 limit 门，累计学时超出 budget 即收手（保持质量顺序不倒挂）。"""
    rows = (await db.scalars(select(Resource))).all()
    wanted = {t.lower() for t in tags}
    hit = [r for r in rows if wanted & {t.lower() for t in r.skill_tags}]
    hit.sort(key=lambda r: resource_rank(r, tags))
    out: list[Resource] = []
    hours = 0.0
    for r in hit:
        if out and hours + r.est_hours > budget:
            break
        out.append(r)
        hours += r.est_hours
        if len(out) >= limit:
            break
    return out


async def create_gaps(db: AsyncSession, session: GrillSession, report: dict) -> None:
    for item in report["items"]:
        if item["conclusion"] == "held" or not item["missed_points"]:
            continue
        # 未被追问到的条目不算薄弱，不生成补课缺口（预算有限时简历条目会多于问答轮数）
        if item["conclusion"] == "doubt" and item["coverage"] == 0 and item["defense"] >= 100:
            continue
        exists = (await db.scalars(
            select(GapItem).where(GapItem.profile_id == session.profile_id,
                                  GapItem.skill_id == item["target"],
                                  GapItem.source_session_id == session.id)
        )).first()
        if exists:
            continue
        text = item["text"] + " " + " ".join(p["q"] for p in item["missed_points"])
        tags = tags_for_text(text)
        resources = await search_resources(db, tags)
        db.add(GapItem(id=f"gap-{session.id[-6:]}-{item['target']}", profile_id=session.profile_id,
                       skill_id=item["target"], source_session_id=session.id, status="open",
                       resource_ids=[r.id for r in resources]))
    await db.commit()


def resource_dto(r: Resource) -> dict:
    return {"id": r.id, "title": r.title, "url": r.url, "type": r.type,
            "skill_tags": r.skill_tags, "quality_tier": r.quality_tier, "est_hours": r.est_hours,
            "platform": r.platform, "lang": r.lang, "author": r.author,
            "episodes": getattr(r, "episodes", 0),
            "custom": bool(getattr(r, "is_custom", False)),
            "note": getattr(r, "note", "")}