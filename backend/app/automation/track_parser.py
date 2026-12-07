"""投递状态通知解析与台账智能合并（支持微信/短信/邮件/牛客/书签抓取文本）。"""
from datetime import datetime, timezone
import re
from urllib.parse import urlsplit

_COMPANY_STOP = re.compile(
    r"(科技有限公司|网络科技有限公司|信息技术有限公司|股份有限公司|有限公司|集团|科技|校园招聘|社招|招聘组|招聘团队|HR团队|HR|校招)$"
)

_DOMAIN_COMPANY = {
    "bytedance.com": "字节跳动",
    "feishu.cn": "字节跳动",
    "tencent.com": "腾讯",
    "alibaba-inc.com": "阿里巴巴",
    "aliyun.com": "阿里云",
    "antgroup.com": "蚂蚁集团",
    "meituan.com": "美团",
    "jd.com": "京东",
    "baidu.com": "百度",
    "huawei.com": "华为",
    "xiaomi.com": "小米",
    "kuaishou.com": "快手",
    "pinduoduo.com": "拼多多",
    "didiglobal.com": "滴滴",
    "netease.com": "网易",
    "163.com": "网易",
    "bilibili.com": "哔哩哔哩",
    "mihoyo.com": "米哈游",
    "xiaohongshu.com": "小红书",
    "zhaopin.com": "智联招聘",
    "zhipin.com": "Boss直聘",
    "nowcoder.com": "牛客",
    "mokahr.com": "",
    "italent.cn": "",
}

_KNOWN_COMPANIES = (
    "字节跳动", "腾讯", "阿里巴巴", "阿里云", "蚂蚁集团", "美团", "京东", "百度", "华为", "小米",
    "快手", "拼多多", "滴滴", "网易", "哔哩哔哩", "B站", "米哈游", "小红书", "携程", "商汤",
    "智谱AI", "MiniMax", "月之暗面", "Kimi", "DeepSeek", "宇树", "大疆", "Shopee", "Shein",
)

_CHANNELS = ("Boss直聘", "牛客", "实习僧", "邮箱", "内推", "小红书", "拉勾", "猎聘", "智联")


def normalize_company(name: str) -> str:
    s = re.sub(r"[\s·\-_/()（）【】\[\]]+", "", (name or "").strip()).lower()
    while True:
        nxt = _COMPANY_STOP.sub("", s)
        if nxt == s or not nxt:
            break
        s = nxt
    return s


def _company_from_sender(sender: str) -> str:
    m = re.search(r"@([a-zA-Z0-9.-]+)", sender or "")
    if m:
        dom = m.group(1).lower()
        for k, v in _DOMAIN_COMPANY.items():
            if (dom == k or dom.endswith("." + k)) and v:
                return v
    dm = re.match(r'^"?([^"<@]{2,24})"?\s*<', sender or "")
    if dm:
        disp = re.sub(r"(校园招聘|招聘组|招聘|HR|团队)$", "", dm.group(1).strip())
        if disp and not re.match(r"^(noreply|no-reply|hr|recruit|talent)", disp, re.I):
            return disp[:24]
    return ""


def _extract_company(block: str, subject: str = "", sender: str = "") -> str:
    joined = f"{subject}\n{block}"
    for m in re.finditer(r"[【\[]([^【\[\]】]{2,24})[】\]]", joined):
        cand = m.group(1).strip()
        if any(x in cand for x in ("通知", "邀请", "面试", "笔试", "系统", "重要", "提醒", "回复")):
            continue
        cleaned = re.sub(r"(校园招聘|社会招聘|招聘|校招|HR|官方)$", "", cand).strip()
        if cleaned and len(cleaned) >= 2:
            return cleaned[:24]
    for pat in (
        r"(?:感谢您(?:投递|应聘|关注|参加)|欢迎加入|欢迎参加)\s*([^\s，,。！!：:]{2,20}?)(?:的|校园|20\d{2}|面试|笔试|岗位|实习)",
        r"来自\s*([^\s，,。！!：:]{2,20}?)\s*(?:HR|面试官|招聘)",
        r"([^\s，,。！!：:]{2,16}?)(?:校园招聘|面试邀约|笔试邀请|录用通知)",
    ):
        pm = re.search(pat, joined)
        if pm:
            c = re.sub(r"(校园招聘|校招|招聘|公司)$", "", pm.group(1).strip())
            if 2 <= len(c) <= 20 and not any(w in c for w in ("我们", "您的", "同学", "先生", "女士", "请您")):
                return c
    for known in _KNOWN_COMPANIES:
        if known.lower() in joined.lower():
            return "哔哩哔哩" if known == "B站" else known
    from_sender = _company_from_sender(sender)
    if from_sender:
        return from_sender
    return ""


def _extract_role(block: str, subject: str = "") -> str:
    joined = f"{subject}\n{block}"
    for pat in (
        r"(?:应聘岗位|投递岗位|面试岗位|职位名称|岗位名称|应聘职位|岗位|职位)[：:\s]+([^\n，,。；;()（）]{2,36})",
        r"申请的[「【\[]?([^\n，,。；;】\]」]{2,34}?)[」】\]]?(?:岗位|职位|进入|已|目前|初筛)",
        r"(?:邀请您参加|进入)\s*(?:[^\s\-—·]{2,12}\s*[-—·]\s*)([^\n，,。]{3,28}(?:工程师|实习生|开发|算法|产品|经理|架构师|研究员|分析))",
    ):
        m = re.search(pat, joined)
        if m:
            role = re.sub(r"[「」【】\[\]]", "", m.group(1)).strip()
            if 2 <= len(role) <= 36:
                return role
    m2 = re.search(
        r"((?:AI|LLM|Agent|RAG|大模型|后端|前端|全栈|算法|Python|Java|Go|C\+\+|数据|测试|产品)[^\n，,。；;]{0,16}(?:开发|工程师|实习生|实习))",
        joined,
        re.I,
    )
    return m2.group(1).strip()[:36] if m2 else ""


def _extract_date(block: str, subject: str = "", received_at: str = "") -> str:
    joined = f"{subject}\n{block}"
    now_year = datetime.now(timezone.utc).year
    m_iso = re.search(r"(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})", joined)
    if m_iso:
        y, mo, d = int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3))
        if 1 <= mo <= 12 and 1 <= d <= 31:
            return f"{y:04d}-{mo:02d}-{d:02d}"
    m_cn = re.search(r"(?:(20\d{2})年)?(\d{1,2})月(\d{1,2})[日号]", joined)
    if m_cn:
        y = int(m_cn.group(1)) if m_cn.group(1) else now_year
        mo, d = int(m_cn.group(2)), int(m_cn.group(3))
        if 1 <= mo <= 12 and 1 <= d <= 31:
            return f"{y:04d}-{mo:02d}-{d:02d}"
    m_ics = re.search(r"DTSTART(?:;[^:]*)?:(\d{4})(\d{2})(\d{2})", joined)
    if m_ics:
        return f"{m_ics.group(1)}-{m_ics.group(2)}-{m_ics.group(3)}"
    if received_at:
        m_rec = re.match(r"(\d{4}-\d{2}-\d{2})", received_at)
        if m_rec:
            return m_rec.group(1)
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def _extract_round_and_status(block: str, subject: str = "") -> tuple[str, str, str]:
    joined = f"{subject}\n{block}".lower()
    is_rejected = any(k in joined for k in (
        "感谢信", "很遗憾", "遗憾地", "未能通过", "未能匹配", "暂不匹配", "不合适",
        "不再推进", "流程结束", "已结束", "淘汰", "落选", "unfortunately", "not moving forward",
    ))
    is_offer = any(k in joined for k in (
        "录用通知", "发放offer", "正式offer", "offer邮件", "录用意向", "意向书", "恭喜您获得", "恭喜录用", "谈薪",
    )) or bool(re.search(r"\boffer\b", joined) and any(k in joined for k in ("恭喜", "录用", "签", "入职", "薪资")))
    is_scheduled = any(k in joined for k in (
        "面试邀请", "约面", "面试通知", "笔试邀请", "笔试通知", "测评通知", "邀请您参加", "请准时参加",
        "面试时间", "腾讯会议", "飞书会议", "zoom", "牛客笔试", "面试链接", "预约面试",
    ))
    is_passed = any(k in joined for k in (
        "已通过", "面试通过", "笔试通过", "进入下一轮", "晋级", "进入复试", "通过初筛",
    ))

    round_name = "一面"
    if is_offer:
        round_name = "HR面" if "hr" in joined else "二面" if "二面" in joined else "三面"
    elif any(k in joined for k in ("hr面", "hrbp", "综合面", "总监面")):
        round_name = "HR面"
    elif any(k in joined for k in ("三面", "3面", "终面", "最终面")):
        round_name = "三面"
    elif any(k in joined for k in ("二面", "2面", "复试", "second round")):
        round_name = "二面"
    elif any(k in joined for k in ("一面", "1面", "初试", "技术面", "电话面", "first round")):
        round_name = "一面"
    elif any(k in joined for k in ("笔试", "在线编程", "上机测试", "coding test")):
        round_name = "笔试"
    elif any(k in joined for k in ("测评", "性格测试", "行测", "心理测试")):
        round_name = "测评"
    elif any(k in joined for k in ("投递成功", "收到您的简历", "已收到简历", "网申", "简历筛选")):
        round_name = "简历"

    if is_rejected:
        return round_name, "failed", "rejected"
    if is_offer:
        return round_name, "passed", "offer"
    if is_scheduled:
        return round_name, "scheduled", "ongoing"
    if is_passed:
        return round_name, "passed", "ongoing"
    return round_name, "pending", "ongoing"


def _extract_note(block: str, subject: str = "", source_url: str = "") -> str:
    parts: list[str] = []
    if subject.strip():
        parts.append(subject.strip()[:50])
    tm = re.search(r"(?:时间[：:\s]*)?(\d{1,2}[:：]\d{2}(?:\s*[-~至]\s*\d{1,2}[:：]\d{2})?)", block)
    if tm:
        parts.append(f"时间 {tm.group(1).replace('：', ':')}")
    mm = re.search(r"(?:会议号|入会号)[：:\s#]*([0-9\- ]{6,16})", block)
    if mm:
        parts.append(f"会议号 {mm.group(1).strip()}")
    if source_url and source_url.startswith("http"):
        host = urlsplit(source_url).hostname or ""
        if host:
            parts.append(f"来源 {host}")
    summary = " · ".join(parts)
    if summary:
        return summary[:140]
    first_line = next((ln.strip() for ln in block.splitlines() if ln.strip()), "")
    return first_line[:120]


def _extract_channel(block: str, default_channel: str, source_url: str) -> str:
    low = f"{block}\n{source_url}".lower()
    for ch in _CHANNELS:
        if ch.lower() in low:
            return ch
    if source_url:
        host = (urlsplit(source_url).hostname or "").lower()
        if "zhipin.com" in host:
            return "Boss直聘"
        if "nowcoder.com" in host:
            return "牛客"
        if "shixiseng.com" in host:
            return "实习僧"
        if host:
            return "官网"
    return default_channel or "通知解析"


def _match_track(company: str, existing_tracks: list[dict]) -> dict | None:
    nc = normalize_company(company)
    if not nc or len(nc) < 2:
        return None
    for tr in existing_tracks:
        nt = normalize_company(tr.get("company", ""))
        if nt and (nt == nc or (len(nt) >= 2 and (nt in nc or nc in nt))):
            return tr
    return None


def _split_blocks(text: str) -> list[str]:
    raw = (text or "").strip()
    if not raw:
        return []
    parts = [p.strip() for p in re.split(r"\n\s*[-=]{3,}\s*\n|\n{3,}", raw) if p.strip()]
    return parts if len(parts) > 1 else [raw]


def parse_notices(
    text: str,
    *,
    subject: str = "",
    sender: str = "",
    received_at: str = "",
    default_channel: str = "",
    source_url: str = "",
    existing_tracks: list[dict] | None = None,
) -> list[dict]:
    """将一段/多段通知或邮件解析成待确认台账更新建议。"""
    tracks = existing_tracks or []
    out: list[dict] = []
    for block in _split_blocks(text):
        company = _extract_company(block, subject=subject, sender=sender)
        role = _extract_role(block, subject=subject)
        round_name, round_status, result = _extract_round_and_status(block, subject=subject)
        date = _extract_date(block, subject=subject, received_at=received_at)
        channel = _extract_channel(block, default_channel=default_channel, source_url=source_url)
        note = _extract_note(block, subject=subject, source_url=source_url)
        matched = _match_track(company, tracks) if company else None
        out.append({
            "company": company or (matched.get("company", "") if matched else ""),
            "role": role or (matched.get("role", "") if matched else ""),
            "round_name": round_name,
            "round_status": round_status,
            "date": date,
            "result": result,
            "channel": channel,
            "note": note,
            "matched_track_id": matched["id"] if matched else None,
            "matched_company": matched.get("company", "") if matched else "",
            "action": "update" if matched else "create",
            "raw_snippet": re.sub(r"\s+", " ", f"{subject} {block}").strip()[:180],
        })
    return out


def merge_round_into_track(rounds: list[dict], item: dict) -> list[dict]:
    """按轮次名增量合并或追加一轮，避免重复写同一轮。"""
    rname = (item.get("round_name") or "一面").strip()[:20]
    new_round = {
        "name": rname,
        "date": (item.get("date") or "")[:10],
        "status": item.get("round_status") or "scheduled",
        "note": (item.get("note") or "")[:200],
    }
    copied = [dict(r) for r in (rounds or [])]
    if rname == "简历":
        return copied
    idx = next((i for i, r in enumerate(copied) if r.get("name") == rname), None)
    if idx is None:
        copied.append(new_round)
    else:
        cur = copied[idx]
        if new_round["date"]:
            cur["date"] = new_round["date"]
        cur["status"] = new_round["status"]
        if new_round["note"] and new_round["note"] not in (cur.get("note") or ""):
            cur["note"] = f"{cur.get('note', '')} · {new_round['note']}".strip(" ·")[:200]
    return copied
