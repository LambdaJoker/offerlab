"""多模态与纯文本简历结构化解析（支持 PDF 文本 / Word .docx / Markdown / 图片扫描件 Vision 识别 + 离线规则解析兜底）。"""
from datetime import datetime, timezone
import io
import re
from typing import Any
import xml.etree.ElementTree as ET
import zipfile

from app.llm.client import is_mock, json_chat, vision_json_chat
from app.schemas.resume import Resume

RESUME_PARSE_SYSTEM = """你是精准的中文简历结构化解析器。将输入的简历内容转化为严格符合以下结构的 JSON 对象（只输出 JSON，绝不编造原文没有的经历或数字）：
{
  "basics": {
    "name": "姓名",
    "label": "求职意向/目标岗位",
    "email": "邮箱",
    "phone": "手机号",
    "gender": "",
    "age": "",
    "summary": "个人总结",
    "website": "",
    "github": ""
  },
  "education": [
    {"school": "学校", "degree": "本科/硕士", "major": "专业", "start": "2022-09", "end": "2026-06", "gpa": "", "courses": [], "honors": []}
  ],
  "skills": [
    {"name": "技能名(如 Python / RAG / Redis)", "claimedLevel": "精通|熟悉|了解", "detail": "原文该项技能具体描述"}
  ],
  "projects": [
    {"name": "项目名", "stack": ["技术栈"], "link": "", "bullets": ["职责与量化成果条目1", "条目2"]}
  ],
  "experience": [
    {"org": "公司/机构", "role": "岗位", "start": "2025-06", "end": "2025-09", "summary": "", "bullets": ["工作成果1", "工作成果2"]}
  ],
  "sections": [
    {"title": "荣誉奖项或校园经历", "items": [{"heading": "标题", "sub": "", "meta": "时间", "bullets": ["详情"]}]}
  ]
}"""

_SEC_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("education", re.compile(r"^(?:[0-9一二三四五六七八九十]+[、.．\s]*)?(?:教育经历|教育背景|学历背景|education)\s*[:：]?$", re.I)),
    ("skills", re.compile(r"^(?:[0-9一二三四五六七八九十]+[、.．\s]*)?(?:专业技能|技能清单|技术栈|核心技能|个人技能|技能|skills|technical\s+skills)\s*[:：]?$", re.I)),
    ("experience", re.compile(r"^(?:[0-9一二三四五六七八九十]+[、.．\s]*)?(?:实习经历|工作经历|工作经验|实习经验|work\s+experience|experience|internship)\s*[:：]?$", re.I)),
    ("projects", re.compile(r"^(?:[0-9一二三四五六七八九十]+[、.．\s]*)?(?:项目经历|项目经验|核心项目|开源项目|projects)\s*[:：]?$", re.I)),
    ("summary", re.compile(r"^(?:[0-9一二三四五六七八九十]+[、.．\s]*)?(?:个人总结|自我评价|个人优势|个人简介|summary|profile|about\s+me)\s*[:：]?$", re.I)),
    ("honors", re.compile(r"^(?:[0-9一二三四五六七八九十]+[、.．\s]*)?(?:荣誉奖项|获奖情况|竞赛获奖|证书资质|校园经历|honors|awards|certificates)\s*[:：]?$", re.I)),
]

_KNOWN_TECH = (
    "Python", "FastAPI", "Django", "Flask", "Java", "Spring", "Golang", "Go", "C++", "C", "Rust",
    "TypeScript", "JavaScript", "React", "Vue", "Next.js", "Node.js", "Tailwind", "SQL", "MySQL",
    "PostgreSQL", "Redis", "MongoDB", "Kafka", "RabbitMQ", "Docker", "Kubernetes", "K8s", "Linux",
    "Git", "PyTorch", "TensorFlow", "LLM", "RAG", "LangChain", "LangGraph", "Agent", "Milvus", "FAISS",
)

_DATE_SPAN_RE = re.compile(
    r"((?:20\d{2}|19\d{2})[./年\-]\d{1,2}(?:[./月\-]\d{1,2}日?)?)\s*(?:[-~—–至到]+)\s*((?:20\d{2}|19\d{2})[./年\-]\d{1,2}(?:[./月\-]\d{1,2}日?)?|至今|现在|present|current)",
    re.I,
)


def extract_docx_bytes(data: bytes) -> str:
    """用标准库从 .docx (ZIP + word/document.xml) 提取纯文本段落，零额外第三方依赖。"""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            xml_bytes = zf.read("word/document.xml")
    except (zipfile.BadZipFile, KeyError) as e:
        raise ValueError("不是有效的 .docx Word 文档（若是旧版 .doc 请另存为 .docx 或导出 PDF）") from e
    root = ET.fromstring(xml_bytes)
    paragraphs: list[str] = []
    for elem in root.iter():
        if elem.tag.endswith("}p"):
            texts = [t.text for t in elem.iter() if t.tag.endswith("}t") and t.text]
            line = "".join(texts).strip()
            if line:
                paragraphs.append(line)
    return "\n".join(paragraphs)


def _clean_line(line: str) -> str:
    s = re.sub(r"^[\s#>*]+", "", line or "").strip()
    return re.sub(r"\*\*(.*?)\*\*", r"\1", s).strip()


def _is_bullet(line: str) -> bool:
    return bool(re.match(r"^(?:[-•·▪▸►*+]|\d+[.)、])\s+", (line or "").strip()))


def _strip_bullet(line: str) -> str:
    return re.sub(r"^(?:[-•·▪▸►*+]|\d+[.)、])\s+", "", (line or "").strip()).strip()


def _detect_level(text: str) -> str:
    if any(k in text for k in ("精通", "深入", "核心", "熟练掌握")):
        return "精通"
    if any(k in text for k in ("了解", "初步", "接触", "基础")):
        return "了解"
    return "熟悉"


def heuristic_parse_resume(raw_text: str) -> dict[str, Any]:
    """离线确定性简历文本结构化提取（无模型密钥时兜底，亦可解析 Markdown / PDF / DOCX 提取出的纯文本）。"""
    raw_lines = [ln.rstrip() for ln in (raw_text or "").splitlines()]
    lines = [ln.strip() for ln in raw_lines if ln.strip()]
    joined = "\n".join(lines)

    email_m = re.search(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", joined)
    phone_m = re.search(r"(?:(?:\+?86)[-\s]?)?(1[3-9]\d{9})", joined)
    gh_m = re.search(r"https?://github\.com/[A-Za-z0-9_.-]+|github\.com/[A-Za-z0-9_.-]+", joined, re.I)
    age_m = re.search(r"(\d{2})\s*岁", joined)
    gender_m = re.search(r"(?:性别[:：\s]*)([男女])|(?:^|[\s|｜/·])([男女])(?:$|[\s|｜/·])", joined)
    role_m = re.search(r"(?:求职意向|目标岗位|应聘岗位|意向岗位)[:：\s]*([^\n|｜/]{2,28})", joined)

    name = ""
    name_m = re.search(r"(?:姓名)[:：\s]*([^\s|｜/，,]{2,12})", joined)
    if name_m:
        name = name_m.group(1).strip()
    else:
        for ln in lines[:5]:
            c = _clean_line(ln)
            c = re.split(r"[\s|｜/·]+", c)[0].strip()
            if 2 <= len(c) <= 10 and not any(k in c for k in ("简历", "求职", "电话", "邮箱", "@", "工程师", "大学", "学院")):
                name = c
                break
    label = role_m.group(1).strip() if role_m else ""
    if not label:
        for ln in lines[:8]:
            m = re.search(r"([A-Za-z0-9\u4e00-\u9fa5][A-Za-z0-9\u4e00-\u9fa5 +#-]{1,20}(?:工程师|实习生|开发|算法|经理|研究员|架构师|产品))", ln)
            if m:
                label = m.group(1).strip()
                break

    buckets: dict[str, list[str]] = {"header": [], "summary": [], "education": [], "skills": [], "projects": [], "experience": [], "honors": []}
    cur_sec = "header"
    for ln in lines:
        cleaned = _clean_line(ln)
        matched_sec = None
        if len(cleaned) <= 20:
            for sec_key, pat in _SEC_PATTERNS:
                if pat.match(cleaned):
                    matched_sec = sec_key
                    break
        if matched_sec:
            cur_sec = matched_sec
            continue
        buckets[cur_sec].append(ln)

    # 教育经历提取
    education: list[dict[str, Any]] = []
    edu_src = buckets["education"] or [ln for ln in buckets["header"] if re.search(r"(大学|学院|University|College)", ln, re.I)]
    cur_edu: dict[str, Any] | None = None
    for ln in edu_src:
        c = _strip_bullet(_clean_line(ln))
        sch_m = re.search(r"([^\s|｜/·，,]{2,20}(?:大学|学院|University|Institute|College))", c, re.I)
        if sch_m:
            if cur_edu:
                education.append(cur_edu)
            dt = _DATE_SPAN_RE.search(c)
            deg_m = re.search(r"(博士|硕士|研究生|本科|学士|大专|Master|Bachelor|Ph\.?D)", c, re.I)
            rest = c.replace(sch_m.group(1), " ")
            if dt:
                rest = rest.replace(dt.group(0), " ")
            if deg_m:
                rest = rest.replace(deg_m.group(1), " ")
            parts = [p.strip() for p in re.split(r"[|｜/·，,\s]+", rest) if len(p.strip()) >= 2]
            cur_edu = {
                "school": sch_m.group(1),
                "degree": deg_m.group(1) if deg_m else "",
                "major": parts[0][:24] if parts else "",
                "start": dt.group(1) if dt else "",
                "end": dt.group(2) if dt else "",
                "gpa": "",
                "courses": [],
                "honors": [],
            }
        elif cur_edu:
            if re.search(r"(GPA|绩点|排名|前\s*\d+%)", c, re.I) and not cur_edu["gpa"]:
                cur_edu["gpa"] = c[:40]
            elif re.search(r"(主修|课程)", c):
                cur_edu["courses"] = [x.strip() for x in re.split(r"[,，、/；;\s]+", re.sub(r"^.*?(?:课程|主修)[:：\s]*", "", c)) if x.strip()][:10]
            elif re.search(r"(奖|荣誉|优秀|竞赛)", c):
                cur_edu["honors"].append(c[:60])
    if cur_edu:
        education.append(cur_edu)

    # 技能提取
    skills: list[dict[str, Any]] = []
    seen_sk: set[str] = set()
    for ln in buckets["skills"]:
        c = _strip_bullet(_clean_line(ln))
        if not c:
            continue
        colon = re.match(r"^([A-Za-z0-9+#./\u4e00-\u9fa5\s]{2,22})[:：]\s*(.+)$", c)
        if colon:
            sk_name = colon.group(1).strip()
            detail = colon.group(2).strip()
            if re.match(r"^(?:精通|熟练掌握|熟练使用|熟练|熟悉|了解|掌握|常用|基础)$", sk_name) and any(
                sep in detail for sep in ("/", "、", ",", "，", ";", "；")
            ):
                lvl = _detect_level(sk_name)
                for tok in re.split(r"[/、,，;；]+", detail):
                    t = tok.strip()
                    if (2 <= len(t) <= 24 or t.upper() in ("C", "R")) and t.lower() not in seen_sk:
                        seen_sk.add(t.lower())
                        skills.append({"name": t, "claimedLevel": lvl, "detail": ""})
                continue
            key = sk_name.lower()
            if key not in seen_sk:
                seen_sk.add(key)
                skills.append({"name": sk_name[:30], "claimedLevel": _detect_level(c), "detail": detail[:140]})
        elif len(c) <= 45 and any(sep in c for sep in ("/", "、", ",", "，")):
            for tok in re.split(r"[/、,，;；]+", c):
                t = tok.strip()
                if 2 <= len(t) <= 24 and t.lower() not in seen_sk:
                    seen_sk.add(t.lower())
                    skills.append({"name": t, "claimedLevel": _detect_level(t), "detail": ""})
        else:
            hit_tech = next((t for t in _KNOWN_TECH if t.lower() in c.lower()), "")
            sk_name = hit_tech or c.split()[0][:20]
            key = sk_name.lower()
            if key and key not in seen_sk:
                seen_sk.add(key)
                skills.append({"name": sk_name, "claimedLevel": _detect_level(c), "detail": c[:140]})
    if not skills:
        for tech in _KNOWN_TECH:
            if re.search(rf"(?<![A-Za-z]){re.escape(tech)}(?![A-Za-z])", joined, re.I):
                skills.append({"name": tech, "claimedLevel": "熟悉", "detail": ""})
                if len(skills) >= 8:
                    break

    def _parse_blocks(sec_lines: list[str], kind: str) -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        cur: dict[str, Any] | None = None
        for raw_ln in sec_lines:
            c = _clean_line(raw_ln)
            if not c:
                continue
            dt = _DATE_SPAN_RE.search(c)
            is_b = _is_bullet(raw_ln) or _is_bullet(c)
            looks_header = (not is_b) and (bool(dt) or (len(c) <= 46 and not c.endswith(("。", "；", ";"))))
            if looks_header and (cur is None or cur["bullets"] or dt):
                if cur and (cur["bullets"] or cur.get("name") or cur.get("org")):
                    items.append(cur)
                title_part = c.replace(dt.group(0), " ").strip() if dt else c
                segs = [p.strip() for p in re.split(r"\s*[|｜·—–\-]\s*|\s{2,}", title_part) if p.strip()]
                if kind == "projects":
                    stack_hits = [t for t in _KNOWN_TECH if t.lower() in c.lower()][:6]
                    cur = {
                        "name": (segs[0] if segs else title_part)[:50],
                        "stack": stack_hits,
                        "link": "",
                        "bullets": [],
                    }
                else:
                    cur = {
                        "org": (segs[0] if segs else title_part)[:40],
                        "role": (segs[1] if len(segs) > 1 else label or "实习生")[:36],
                        "start": dt.group(1) if dt else "",
                        "end": dt.group(2) if dt else "",
                        "summary": "",
                        "bullets": [],
                    }
            else:
                btxt = _strip_bullet(c)
                if not btxt:
                    continue
                if cur is None:
                    cur = (
                        {"name": "核心项目经历", "stack": [], "link": "", "bullets": []}
                        if kind == "projects"
                        else {"org": "实习/工作经历", "role": label or "研发工程师", "start": "", "end": "", "summary": "", "bullets": []}
                    )
                cur["bullets"].append(btxt[:240])
                if kind == "projects" and len(cur["stack"]) < 6:
                    for t in _KNOWN_TECH:
                        if t.lower() in btxt.lower() and t not in cur["stack"]:
                            cur["stack"].append(t)
        if cur and (cur["bullets"] or cur.get("name") or cur.get("org")):
            items.append(cur)
        return items

    projects = _parse_blocks(buckets["projects"], "projects")
    experience = _parse_blocks(buckets["experience"], "experience")
    sections = []
    if buckets["honors"]:
        hon_bullets = [_strip_bullet(_clean_line(x)) for x in buckets["honors"] if _strip_bullet(_clean_line(x))]
        if hon_bullets:
            sections.append({
                "title": "荣誉与校园经历",
                "items": [{"heading": "获奖与经历汇总", "sub": "", "meta": "", "bullets": hon_bullets[:10]}],
            })

    summary = " ".join(_strip_bullet(_clean_line(x)) for x in buckets["summary"])[:300]
    gh_val = gh_m.group(0) if gh_m else ""
    if gh_val and not gh_val.startswith("http"):
        gh_val = "https://" + gh_val

    return {
        "basics": {
            "name": name or "未命名候选人",
            "label": label,
            "email": email_m.group(0) if email_m else "",
            "phone": phone_m.group(1) if phone_m else "",
            "gender": (gender_m.group(1) or gender_m.group(2) or "") if gender_m else "",
            "age": age_m.group(1) if age_m else "",
            "summary": summary,
            "website": "",
            "github": gh_val,
        },
        "education": education,
        "skills": skills,
        "projects": projects,
        "experience": experience,
        "sections": sections,
    }


def normalize_parsed_resume(raw: dict[str, Any], profile_id: str = "") -> dict[str, Any]:
    """把 LLM 或规则解析出的松散 JSON 规范化为 100% 通过 Resume Schema（含全局唯一稳定 ID）的对象。"""
    b_in = raw.get("basics") if isinstance(raw.get("basics"), dict) else {}
    basics = {
        "name": str(b_in.get("name") or raw.get("name") or "未命名候选人").strip()[:40] or "未命名候选人",
        "label": str(b_in.get("label") or b_in.get("title") or "").strip()[:60],
        "email": str(b_in.get("email") or "").strip()[:80],
        "phone": str(b_in.get("phone") or "").strip()[:30],
        "gender": str(b_in.get("gender") or "").strip()[:10],
        "age": str(b_in.get("age") or "").strip()[:10],
        "summary": str(b_in.get("summary") or "").strip()[:500],
        "photo": str(b_in.get("photo") or ""),
        "website": str(b_in.get("website") or b_in.get("url") or "").strip()[:160],
        "github": str(b_in.get("github") or "").strip()[:160],
    }

    def _mk_bullets(raw_bullets: Any, prefix: str) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        if not isinstance(raw_bullets, list):
            return out
        for idx, item in enumerate(raw_bullets):
            text = str(item.get("text") if isinstance(item, dict) else item or "").strip()
            if not text:
                continue
            out.append({
                "id": f"{prefix}-b{len(out) + 1}",
                "text": text[:300],
                "x-defense": {"interrogated": 0, "held": 0, "broken": 0},
            })
        return out

    education = []
    for i, e in enumerate(raw.get("education") or []):
        if not isinstance(e, dict):
            continue
        school = str(e.get("school") or e.get("institution") or "").strip()
        if not school and not e.get("major"):
            continue
        education.append({
            "id": f"ed-{i + 1:02d}",
            "school": school[:60],
            "degree": str(e.get("degree") or e.get("studyType") or "").strip()[:24],
            "major": str(e.get("major") or e.get("area") or "").strip()[:40],
            "start": str(e.get("start") or e.get("startDate") or "").strip()[:20],
            "end": str(e.get("end") or e.get("endDate") or "").strip()[:20],
            "gpa": str(e.get("gpa") or e.get("score") or "").strip()[:30],
            "courses": [str(c).strip()[:30] for c in (e.get("courses") or []) if str(c).strip()][:12],
            "honors": [str(h).strip()[:60] for h in (e.get("honors") or []) if str(h).strip()][:8],
        })

    skills = []
    seen_skill_names: set[str] = set()
    for s in raw.get("skills") or []:
        if isinstance(s, str):
            s = {"name": s, "claimedLevel": "熟悉"}
        if not isinstance(s, dict):
            continue
        sname = str(s.get("name") or "").strip()[:40]
        if not sname or sname.lower() in seen_skill_names:
            continue
        seen_skill_names.add(sname.lower())
        lvl = str(s.get("claimedLevel") or s.get("level") or "熟悉").strip()
        if lvl not in ("了解", "熟悉", "精通"):
            lvl = _detect_level(lvl)
        kw_detail = "、".join(str(k).strip() for k in (s.get("keywords") or []) if str(k).strip())
        skills.append({
            "id": f"sk-{len(skills) + 1:02d}",
            "name": sname,
            "claimedLevel": lvl,
            "verifiedLevel": "",
            "lastVerifiedAt": "",
            "detail": str(s.get("detail") or kw_detail or "").strip()[:160],
            "x-evidence": [],
        })

    projects = []
    for p in raw.get("projects") or []:
        if not isinstance(p, dict):
            continue
        pid = f"pr-{len(projects) + 1:02d}"
        bullets = _mk_bullets(p.get("bullets") or p.get("highlights") or [], pid)
        if not bullets and p.get("description"):
            bullets = _mk_bullets([p["description"]], pid)
        pname = str(p.get("name") or "").strip()[:60]
        if not pname and not bullets:
            continue
        stack_in = p.get("stack") or p.get("keywords") or []
        if isinstance(stack_in, str):
            stack_in = [x.strip() for x in re.split(r"[,，/、\s]+", stack_in) if x.strip()]
        projects.append({
            "id": pid,
            "name": pname or f"项目 {len(projects) + 1}",
            "stack": [str(st).strip()[:24] for st in stack_in if str(st).strip()][:8],
            "link": str(p.get("link") or p.get("url") or "").strip()[:160],
            "bullets": bullets,
        })

    exp_source = raw.get("experience") or raw.get("work") or []
    experience = []
    for ex in exp_source:
        if not isinstance(ex, dict):
            continue
        eid = f"ex-{len(experience) + 1:02d}"
        bullets = _mk_bullets(ex.get("bullets") or ex.get("highlights") or [], eid)
        org = str(ex.get("org") or ex.get("name") or ex.get("company") or "").strip()[:60]
        role = str(ex.get("role") or ex.get("position") or "").strip()[:40]
        if not org and not bullets:
            continue
        experience.append({
            "id": eid,
            "org": org or "实习单位",
            "role": role,
            "start": str(ex.get("start") or ex.get("startDate") or "").strip()[:20],
            "end": str(ex.get("end") or ex.get("endDate") or "").strip()[:20],
            "summary": str(ex.get("summary") or "").strip()[:200],
            "bullets": bullets,
        })

    sections = []
    for sec in raw.get("sections") or []:
        if not isinstance(sec, dict):
            continue
        sid = f"sec-{len(sections) + 1:02d}"
        items_out = []
        for it in sec.get("items") or []:
            if not isinstance(it, dict):
                continue
            iid = f"{sid}-i{len(items_out) + 1}"
            bullets = _mk_bullets(it.get("bullets") or [], iid)
            heading = str(it.get("heading") or "").strip()[:60]
            if not heading and not bullets:
                continue
            items_out.append({
                "id": iid,
                "heading": heading or "条目",
                "sub": str(it.get("sub") or "").strip()[:60],
                "meta": str(it.get("meta") or "").strip()[:30],
                "bullets": bullets,
            })
        if items_out:
            sections.append({
                "id": sid,
                "title": str(sec.get("title") or "附加模块").strip()[:30],
                "items": items_out,
            })

    normalized = {
        "basics": basics,
        "education": education,
        "skills": skills,
        "experience": experience,
        "projects": projects,
        "sections": sections,
        "x-meta": {
            "schemaVersion": "1.0",
            "profileId": profile_id,
            "updatedAt": datetime.now(timezone.utc).isoformat(),
            "hidden": [],
        },
    }
    validated = Resume.model_validate(normalized)
    return validated.model_dump(by_alias=True)


async def parse_multimodal_resume(
    *,
    text: str = "",
    images: list[str] | None = None,
    profile_id: str = "",
) -> dict[str, Any]:
    """优先使用大模型（文本 JSON / 视觉多模态）精细结构化，离线或失败时平滑降级到规则提取。"""
    clean_text = (text or "").strip()
    imgs = [u for u in (images or []) if u.startswith("data:image/")]
    mode_used = "heuristic"
    note = ""

    if imgs and not clean_text:
        parsed_raw = await vision_json_chat(
            RESUME_PARSE_SYSTEM,
            "请完整识别图片中的中文/英文简历信息并输出结构化 JSON。",
            imgs,
        )
        mode_used = "vision_llm"
        resume = normalize_parsed_resume(parsed_raw, profile_id=profile_id)
        return {"resume": resume, "mode": mode_used, "note": "已由多模态视觉大模型识别结构化"}

    if not clean_text:
        raise ValueError("未提取到有效简历文本或图片，请检查文件内容是否为空")

    if not is_mock():
        try:
            parsed_raw = await json_chat(
                [
                    {"role": "system", "content": RESUME_PARSE_SYSTEM},
                    {"role": "user", "content": clean_text[:12000]},
                ],
                temperature=0.1,
                mock_factory=lambda: heuristic_parse_resume(clean_text),
            )
            mode_used = "llm"
            resume = normalize_parsed_resume(parsed_raw, profile_id=profile_id)
            return {"resume": resume, "mode": mode_used, "note": "已由真实大模型完成精准字段拆解"}
        except Exception as e:  # noqa: BLE001
            note = f"模型提取回退离线规则解析（{e}）"

    parsed_raw = heuristic_parse_resume(clean_text)
    resume = normalize_parsed_resume(parsed_raw, profile_id=profile_id)
    return {
        "resume": resume,
        "mode": mode_used,
        "note": note or "已由本地规则引擎离线解析（配置大模型后可获得更细颗粒度的条目拆分）",
    }
