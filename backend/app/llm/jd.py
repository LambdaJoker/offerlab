"""实习雷达：JD 粘贴 → 结构化提取（零爬虫，§2.4）。"""
import re

from app.core.config import settings
from app.llm.client import json_chat

SYSTEM = """你是岗位JD解析器。从招聘JD文本提取结构化信息。只输出JSON：
{"title":"岗位名","company":"公司名(无则空串)","required_skills":["要求技能"],"bonus_skills":["加分项"],"salary":"薪资(无则空串)","location":"地点(无则空串)","deadline":"截止日期(无则空串)"}
技能用简短通用名（如 RAG / FastAPI / React / C++ / SQL）。"""

_SKILL_KEYS = ["rag", "fastapi", "react", "typescript", "python", "c++", "cpp", "sql", "postgres",
               "docker", "langchain", "agent", "prompt", "embedding", "向量", "检索", "linux", "git",
               "tailwind", "node", "redis", "kafka", "pytorch", "transformer", "llm", "大模型"]


def _mock_extract(text: str) -> dict:
    low = text.lower()
    req = [k for k in _SKILL_KEYS if k in low]
    salary = re.search(r"\d+[kK千]?\s*[-~至]\s*\d+[kK千]?", text)
    loc = re.search(r"(北京|上海|深圳|杭州|广州|成都|远程|南京|武汉|西安)", text)
    deadline = re.search(r"(20\d{2}[-/年]\d{1,2}[-/月]\d{1,2})", text)
    title = re.search(r"(招聘|诚聘|招)[:：]?\s*([^\n,，]{2,20})", text)
    return {
        "title": title.group(2).strip() if title else "AI 应用开发实习生",
        "company": "",
        "required_skills": req or ["python", "llm"],
        "bonus_skills": [k for k in ("rag", "agent", "langchain") if k in low and k not in req],
        "salary": salary.group(0) if salary else "",
        "location": loc.group(1) if loc else "",
        "deadline": deadline.group(1) if deadline else "",
    }


async def extract_jd(raw_text: str) -> dict:
    return await json_chat(
        [{"role": "system", "content": SYSTEM}, {"role": "user", "content": raw_text}],
        model=settings.model_chat, temperature=0.2, mock_factory=lambda: _mock_extract(raw_text),
    )