"""Mock 模式对话智能：分析候选人回答 + 生成 varied、贴合上下文、不复述原话的追问/点评/内心OS。
真实模式不使用本模块（仅 mock_factory / mock_text 兜底），但保证无 key 演示也"像真人"。"""
import hashlib
import re

TECH_WORDS = [
    "redis", "mysql", "postgres", "faiss", "milvus", "rag", "llm", "agent", "fastapi",
    "django", "flask", "react", "vue", "kafka", "rabbitmq", "docker", "kubernetes", "k8s",
    "grpc", "websocket", "sse", "jwt", "oauth", "nginx", "linux", "python", "java", "golang",
    "rust", "typescript", "sql", "elasticsearch", "mongodb", "spark", "flink", "pytorch",
    "索引", "事务", "并发", "缓存", "分词", "向量", "召回", "微调", "量化", "吞吐", "延迟",
    "一致性", "幂等", "限流", "熔断", "分库", "分表", "消息队列", "线程", "协程", "内存",
    "哈希", "死锁", "降级", "灰度", "压测", "埋点", "转化率", "留存", "日活", "峰值",
]
VAGUE_MARKERS = ("大概", "可能", "应该", "差不多", "一些", "很多", "比较", "还行", "一般",
                 "随便", "忘记", "记不清", "不太清楚", "说不清", "差不多吧")
STUCK_MARKERS = ("不知道", "不会", "没思路", "想不出", "想不起来", "跳过", "放弃", "没了",
                 "就这些", "答不上", "没点子", "说不出来", "不了解")


def stuck(text: str) -> bool:
    """候选人明确卡壳/投降：放行进入下一环节，不再无限追问。"""
    t = (text or "").strip()
    return len(t) < 6 or any(k in t for k in STUCK_MARKERS)
STAR_MARKERS = ("背景", "任务", "行动", "结果", "首先", "然后", "最后", "当时", "目标",
                "我负责", "最终", "于是", "为此")


def _seed(*parts) -> int:
    return int(hashlib.md5("|".join(str(p) for p in parts).encode("utf-8")).hexdigest(), 16)


def pick(pool: list[str], *seed_parts) -> str:
    return pool[_seed(*seed_parts) % len(pool)]


def rotate(pool: list[str], n: int) -> str:
    """按轮次轮换，保证相邻两轮话术模板不重复。"""
    return pool[n % len(pool)]


def analyze(text: str) -> dict:
    t = (text or "").strip()
    nums = re.findall(r"(?<![A-Za-z0-9])\d+(?:\.\d+)?\s*(?:%|ms|s|QPS|qps|万|k|K|倍|条|个|次|人|天|小时|块|元)?", t)
    nums = [n.strip() for n in nums if n.strip()]
    latin = [w for w in re.findall(r"[A-Za-z][A-Za-z0-9_+#.\-]{2,}", t)]
    domain = [w for w in TECH_WORDS if w.lower() in t.lower()]
    anchor = latin[0] if latin else (domain[0] if domain else None)
    return {
        "len": len(t),
        "nums": nums,
        "quant": bool(nums),
        "star": any(k in t for k in STAR_MARKERS),
        "latin": latin,
        "domain": domain,
        "anchor": anchor,
        "vague": any(k in t for k in VAGUE_MARKERS) or len(t) < 25,
        "detailed": len(t) >= 40,
    }


# ---------- 拷打室 ----------
def grill_question(item_text: str, focus_q: str, prev_answer: str, turn: int,
                   difficulty: str, suspicion: int) -> str:
    a = analyze(prev_answer)
    focus = focus_q.rstrip("？?。.")
    if turn <= 1:
        lead = rotate([
            f"先看你这条：{item_text}。",
            f"简历上写「{item_text}」，我们逐条过。",
            f"开场第一条，{item_text}。",
        ], turn)
    elif a["anchor"]:
        lead = rotate([
            f"你刚提到 {a['anchor']}，顺着这个往下挖。",
            f"有意思，你用了 {a['anchor']}。那我问细一点。",
            f"别停在 {a['anchor']} 这个名字上，我要听里面的东西。",
            f"{a['anchor']} 这块你既然写了，就讲透。",
        ], turn)
    elif a["vague"]:
        lead = rotate([
            "刚才那段太飘了，落不了地。换个角度问。",
            "你绕开了关键处。我直接问。",
            "没听到实的东西，再来。",
        ], turn)
    else:
        lead = rotate([
            "继续，下一个点。",
            "好，往下追。",
            "这条还没完，接着问。",
        ], turn)
    tail = {
        "hr": rotate(["说清楚就行，不用紧张。", "给我个能核实的说法。", "简单讲，但别空。"], turn),
        "tech": rotate(["要原理和取舍，不要名词堆砌。", "讲到实现层，别停在概念。", "给出你的判断依据。"], turn),
        "pressure": rotate(["量化口径呢？别给我形容词。", "证据在哪？空口无凭。", "这说法站得住吗？我要数字。"], turn),
    }[difficulty]
    return f"{lead}{focus}？{tail}"


def grill_os(hit: list, missed: list, defense: int, suspicion: int, turn: int, difficulty: str) -> str:
    if hit and not missed:
        return rotate([
            f"嗯，这条防线{defense}了，算他守住了。换下一条。",
            "细节对得上，不是背的。行，记一笔。",
            f"覆盖满了，{defense} 防线挺稳。有点东西。",
            "这回答落地了，怀疑度往下压一点。",
        ], turn)
    if hit:
        return rotate([
            f"命中一部分，但还有{len(missed)}个点没碰。防线{defense}，继续磨。",
            "半对半错，先记命中，剩下的追到底。",
            f"沾边了但没讲透，{defense} 防线先挂着。",
        ], turn)
    return rotate([
        f"空的。防线掉到{defense}，再追紧一点。",
        "这回答虚得厉害，怀疑度往上加。",
        f"没一个考点沾边，{defense} 防线快穿了。",
        "背模板呢？我不吃这套，继续压。",
        f"怀疑度{suspicion}了，这条基本站不住。",
    ], turn)


def grill_close(counts: dict, suspicion: int) -> str:
    if counts["broken"] >= 2:
        return pick([
            f"今天{counts['broken']}条防线被击穿，怀疑度{suspicion}。回去把这几条措辞降级或补实，再来。",
            "击穿的不止一处。简历不是写出来的，是答出来的。补课去。",
        ], counts["broken"], suspicion)
    if counts["held"] >= 2:
        return pick([
            f"{counts['held']}条守住了，不错。但别松劲，剩下的疑问点补完再来复拷。",
            "大部分防线稳固，这份简历有底气。保持。",
        ], counts["held"])
    return pick([
        "有守有穿，中间地带最危险。把疑问点补成命中，再来一局。",
        f"怀疑度停在{suspicion}。不算差，但还不够硬。继续磨。",
    ], suspicion)


# ---------- 模拟面试 ----------
def interview_question(bank_q: str, label: str, skills: list[str], turn: int) -> str:
    q = bank_q.rstrip("？?。.")
    skill = skills[0] if skills else None
    if skill and turn % 2 == 1:
        lead = pick([
            f"你简历里写了 {skill}，",
            f"结合你的 {skill} 背景，",
            f"看你有 {skill} 经验，",
        ], skill, turn)
    elif label:
        lead = pick([
            f"针对{label}这个方向，",
            f"按{label}岗位的要求，",
            "",
        ], label, turn)
    else:
        lead = ""
    return f"{lead}{q}？"


def interview_followup(prev_q: str, prev_a: str, weakness: str, stage_label: str, round_no: int) -> str:
    a = analyze(prev_a)
    anchor = a["anchor"]
    if weakness == "缺量化证据":
        lead = pick(["还是没听到数字。", "方向对，但缺口径。", "别给我形容词。"], round_no)
        tail = pick([
            f"{anchor or '这块'}到底提升多少？给个能复现的口径。",
            "规模、延迟、收益，挑一个报数。",
            "基线多少、改后多少、怎么测的？",
        ], round_no)
    elif weakness == "缺 STAR 结构":
        lead = pick(["信息有但结构散。", "听不到主线。", "你跳步了。"], round_no)
        tail = pick([
            f"把{anchor or '这件事'}按背景→任务→行动→结果重讲一遍。",
            "你当时的行动是什么、结果是什么？补这两步。",
            "先结论再过程，重说。",
        ], round_no)
    elif anchor:
        lead = pick([
            f"你刚提到 {anchor}，但没讲透。",
            f"{anchor} 这块我不放过。",
            f"顺着 {anchor} 再下一层。",
        ], round_no)
        tail = pick([
            "为什么选这个方案？对比过哪些替代？",
            "底层原理是什么？去掉这一步会怎样？",
            "这里最难的坑是什么？你怎么解决的？",
        ], round_no)
    else:
        lead = pick(["刚才那段太浅。", "这个点我不放过。", "再下一层。"], round_no)
        tail = pick([
            "为什么选这个方案？对比过哪些替代？",
            "底层原理是什么？去掉这一步会怎样？",
            "这里最难的坑是什么？你怎么解决的？",
        ], round_no)
    return f"{lead}{tail}"


def interview_comment(a: dict, stage_id: str, score: int) -> str:
    bits = []
    if a["quant"]:
        bits.append(f"有量化（{a['nums'][0]}）")
    else:
        bits.append("缺量化证据")
    if a["star"]:
        bits.append("结构清楚")
    else:
        bits.append("缺 STAR 闭环")
    if a["vague"]:
        bits.append("措辞偏虚")
    if stage_id == "reverse":
        return pick([
            "反问有信息量，说明做过功课。" if score >= 70 else "反问太泛，问点团队/业务/成长的具体问题。",
            "这个问题问到了点子上。" if score >= 70 else "别问薪资福利开场，先问业务与技术挑战。",
        ], score)
    tail = pick([
        "补一句业务收益就更完整。",
        "把『我做了什么』换成『带来了什么改变』。",
        "细节再落地一点，别停在流程描述。",
        "下次先给结论再展开。",
    ], stage_id, score)
    return "，".join(bits) + "。" + tail


def interview_close(overall: int, weak: list[str]) -> str:
    if overall >= 80:
        return pick([
            f"整体{overall}分，表达和结构都在线。保持这个状态去真面。",
            "表现不错，几个环节都稳。回去等好消息吧。",
        ], overall)
    if weak:
        return pick([
            f"整体{overall}分，{'、'.join(weak)}偏弱。针对性补一轮再来。",
            f"{overall}分，问题集中在{'、'.join(weak)}。别慌，能练出来。",
        ], overall, weak)
    return pick([
        f"整体{overall}分，中规中矩。把量化和结构再打磨一下。",
        "面试结束，表现已记录。还有提升空间，继续练。",
    ], overall)
