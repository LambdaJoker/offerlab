"""自我介绍 / 求职信生成 API（P2）：基于共享档案简历 + JD，STAR 结构 + 量化口径。"""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.profiles import get_profile_or_404, latest_resume
from app.core.config import settings
from app.db import get_session
from app.llm.client import stream_chat
from app.models import JdTarget

router = APIRouter(prefix="/api/profiles", tags=["generate"])

KINDS = {"self_intro": "自我介绍", "cover_letter": "求职信", "greeting": "打招呼语"}

SYSTEM = """你是求职文案Agent。基于候选人简历与目标JD，撰写中文文案。要求：
- 自我介绍：150字左右，STAR 结构，突出与JD匹配的量化成果，口语化、可直接背诵。
- 求职信：300字左右，开头点明应聘岗位，中段用2-3个量化成果证明匹配，结尾表达意愿。
- 打招呼语：80-120字精炼版，用于 Boss直聘 / 牛客 / 内推首条冷启动消息；开头直接点名岗位与核心技术栈，带 1 个最硬核量化数据，结尾礼貌询问是否方便发简历进一步交流。
只输出文案正文，不要标题、不要解释。所有成果必须来自简历，不得编造。"""


class GenerateRequest(BaseModel):
    kind: str = "self_intro"
    jd_id: str | None = None


def _mock_text(kind: str, resume: dict, jd: dict | None) -> str:
    basics = resume.get("basics", {})
    name = basics.get("name", "候选人")
    label = basics.get("label") or (jd.get("title") if jd else "") or "目标岗位"
    skills = [s["name"] for s in resume.get("skills", [])][:4]
    skill_str = "、".join(skills) if skills else "相关技术"
    bullets = []
    for p in resume.get("projects", []):
        for b in p.get("bullets", []):
            bullets.append(b["text"])
    for e in resume.get("experience", []):
        for b in e.get("bullets", []):
            bullets.append(b["text"])
    highlight = bullets[0] if bullets else "在项目中积累了扎实的落地经验"
    company = jd.get("company") if jd else ""
    if kind == "self_intro":
        return (f"面试官好，我是{name}，应聘{label}。我熟悉{skill_str}。"
                f"代表性成果：{highlight}。这段经历让我具备了岗位所需的核心能力，"
                f"希望有机会加入团队，把经验转化为实际价值。")
    if kind == "greeting":
        return (f"您好！看到贵司在招{label}，我非常感兴趣。我是{name}，熟悉{skill_str}，"
                f"过往曾落地：{highlight}。和岗位方向很贴合，方便发一份完整简历给您看看吗？")
    return (f"尊敬的{company or '招聘团队'}：\n\n"
            f"您好！我是{name}，诚挚应聘{label}一职。我熟悉{skill_str}，与岗位要求高度契合。\n\n"
            f"在过往实践中，{highlight}。这些成果证明我具备岗位所需的技术深度与落地能力。\n\n"
            f"期待能加入贵团队，以量化成果持续创造价值。感谢您的时间，盼复。\n\n{name}")


@router.post("/{pid}/generate")
async def generate(pid: str, body: GenerateRequest, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, pid)
    if body.kind not in KINDS:
        raise HTTPException(422, f"kind must be one of {list(KINDS)}")
    row = await latest_resume(db, pid)
    if row is None:
        raise HTTPException(404, "该档案还没有简历")
    resume = row.json
    jd = None
    if body.jd_id:
        j = await db.get(JdTarget, body.jd_id)
        if j and j.profile_id == pid and j.structured_json:
            jd = j.structured_json
    jd_desc = ""
    if jd:
        jd_desc = f"\n目标JD：{jd.get('title', '')} @ {jd.get('company', '')}，要求技能：{', '.join(jd.get('required_skills', []))}"
    exp_bullets = [b["text"] for e in resume.get("experience", []) for b in e.get("bullets", [])]
    proj_bullets = [b["text"] for p in resume.get("projects", []) for b in p.get('bullets', [])]
    prompt = (f"候选人简历：\n{resume.get('basics', {})}\n技能：{[s['name'] for s in resume.get('skills', [])]}"
              f"\n工作/实习成果：{exp_bullets}"
              f"\n项目成果：{proj_bullets}"
              f"{jd_desc}\n\n请撰写：{KINDS[body.kind]}")
    text = ""
    async for token in stream_chat(
        [{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}],
        model=settings.model_report, temperature=0.6, mock_text=_mock_text(body.kind, resume, jd),
    ):
        text += token
    return {"kind": body.kind, "label": KINDS[body.kind], "text": text.strip(), "jd_id": body.jd_id}