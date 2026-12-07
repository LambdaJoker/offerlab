import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { decodeIngestPayload, type IngestPayload, type SyncCandidate } from "../lib/trackParser";
import { toast } from "../store/ui";

const ROUND_OPTIONS = ["简历", "测评", "笔试", "一面", "二面", "三面", "HR面"];
const RSTATUS_OPTIONS = [
  { id: "scheduled", label: "已约" },
  { id: "pending", label: "等反馈" },
  { id: "passed", label: "通过" },
  { id: "failed", label: "挂了" },
] as const;

function guessKind(p: IngestPayload | null, modeParam: string | null): "jd" | "track" {
  if (modeParam === "jd" || modeParam === "track") return modeParam;
  const text = `${p?.title || ""}\n${p?.text || ""}`.toLowerCase();
  if (/(岗位职责|任职要求|工作职责|职位描述|job description|qualifications|responsibilities)/.test(text)) {
    return "jd";
  }
  return "track";
}

export default function IngestPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [params] = useSearchParams();
  const [payload] = useState<IngestPayload | null>(() => decodeIngestPayload(hash));
  const [kind, setKind] = useState<"jd" | "track">(() => guessKind(payload, params.get("mode")));
  const [rawText, setRawText] = useState(() => {
    if (!payload) return "";
    return [payload.title, payload.url ? `来源: ${payload.url}` : "", payload.text].filter(Boolean).join("\n\n");
  });
  const [sourceUrl, setSourceUrl] = useState(() => payload?.url || "");
  const [candidates, setCandidates] = useState<SyncCandidate[]>([]);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!payload || kind !== "track" || !rawText.trim() || candidates.length > 0) return;
    setParsing(true);
    api.post<{ items: SyncCandidate[] }>(`/profiles/${id}/tracks/parse-notice`, {
      text: rawText,
      subject: payload.title,
      source_url: sourceUrl,
    })
      .then((res) => setCandidates(res.items || []))
      .catch(() => {})
      .finally(() => setParsing(false));
    // 仅首次自动解析传入载荷
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const parseNow = async () => {
    if (!rawText.trim()) return;
    setParsing(true);
    try {
      const res = await api.post<{ items: SyncCandidate[] }>(`/profiles/${id}/tracks/parse-notice`, {
        text: rawText,
        source_url: sourceUrl,
      });
      setCandidates(res.items || []);
      toast(`识别出 ${res.items?.length || 0} 条进度信息`, { tone: "ok" });
    } catch (e) {
      toast(`解析失败：${(e as Error).message}`, { tone: "warn" });
    } finally {
      setParsing(false);
    }
  };

  const applyTrack = async () => {
    const valid = candidates.filter((c) => c.company.trim());
    if (!valid.length) {
      toast("请至少填写一条有效公司名后再写入台账", { tone: "warn" });
      return;
    }
    setSaving(true);
    try {
      const res = await api.post<{ created: number; updated: number }>(`/profiles/${id}/tracks/apply-sync`, {
        items: valid,
      });
      toast(`已写入面试台账：新增 ${res.created} 条，合并 ${res.updated} 条`, { tone: "ok" });
      navigate(`/p/${id}/tracker`);
    } catch (e) {
      toast(`写入台账失败：${(e as Error).message}`, { tone: "warn" });
    } finally {
      setSaving(false);
    }
  };

  const extractJd = async () => {
    if (!rawText.trim()) return;
    setSaving(true);
    try {
      await api.post("/jds/extract", { profile_id: id, raw_text: rawText });
      toast("已解析结构化 JD 并收入实习雷达", { tone: "ok" });
      navigate(`/p/${id}/radar`);
    } catch (e) {
      toast(`JD 提取失败：${(e as Error).message}`, { tone: "warn" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">网页采集导入确认</h1>
          <p className="mt-1 text-sm text-muted">
            接收浏览器小书签或剪贴板带来的页面内容，确认归属后直接写入「面试台账」或「实习雷达」。
          </p>
        </div>
        <div className="seg">
          <button type="button" onClick={() => setKind("track")} className={`seg-item ${kind === "track" ? "active" : ""}`}>
            写入面试台账
          </button>
          <button type="button" onClick={() => setKind("jd")} className={`seg-item ${kind === "jd" ? "active" : ""}`}>
            解析为岗位 JD
          </button>
        </div>
      </header>

      <div className="card space-y-3 p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="text-xs text-muted sm:col-span-2">
            来源链接（可选）
            <input value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="https://..." className="input mt-1 w-full" />
          </label>
          <div className="flex items-end gap-2">
            {kind === "track" && (
              <button type="button" onClick={parseNow} disabled={parsing || !rawText.trim()} className="btn-soft w-full text-xs">
                {parsing ? "识别中…" : "重新智能解析"}
              </button>
            )}
          </div>
        </div>
        <label className="block text-xs text-muted">
          采集或粘贴的正文内容
          <textarea
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            rows={7}
            placeholder="如果刚点完小书签发现未带入，直接按 Ctrl+V 粘贴剪贴板里的采集文本即可…"
            className="input mt-1 w-full resize-y font-mono text-xs"
          />
        </label>
      </div>

      {kind === "track" ? (
        <div className="card space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">台账字段预览</h2>
            <span className="text-xs text-muted">支持直接微调识别结果</span>
          </div>
          {candidates.length === 0 ? (
            <p className="text-xs text-muted">点击上方「重新智能解析」提取公司、轮次、时间与状态。</p>
          ) : (
            <div className="space-y-2.5">
              {candidates.map((c, idx) => (
                <div key={idx} className="subcard grid grid-cols-2 gap-2.5 p-3 text-xs sm:grid-cols-6">
                  <div className="col-span-2 flex items-center gap-2 sm:col-span-6">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${c.matched_track_id ? "bg-accent/10 text-accent" : "bg-held/10 text-held"}`}>
                      {c.matched_track_id ? `合并到已有 · ${c.matched_company}` : "新建公司行"}
                    </span>
                    <span className="truncate text-[11px] text-muted">{c.raw_snippet}</span>
                  </div>
                  <input
                    value={c.company}
                    onChange={(e) => setCandidates((list) => list.map((x, i) => (i === idx ? { ...x, company: e.target.value } : x)))}
                    placeholder="公司 *"
                    className="input"
                  />
                  <input
                    value={c.role}
                    onChange={(e) => setCandidates((list) => list.map((x, i) => (i === idx ? { ...x, role: e.target.value } : x)))}
                    placeholder="岗位"
                    className="input"
                  />
                  <select
                    value={c.round_name}
                    onChange={(e) => setCandidates((list) => list.map((x, i) => (i === idx ? { ...x, round_name: e.target.value } : x)))}
                    className="input"
                  >
                    {ROUND_OPTIONS.map((rn) => <option key={rn} value={rn}>{rn}</option>)}
                  </select>
                  <select
                    value={c.round_status}
                    onChange={(e) => setCandidates((list) => list.map((x, i) => (i === idx ? { ...x, round_status: e.target.value as SyncCandidate["round_status"] } : x)))}
                    className="input"
                  >
                    {RSTATUS_OPTIONS.map((rs) => <option key={rs.id} value={rs.id}>{rs.label}</option>)}
                  </select>
                  <input
                    type="date"
                    value={c.date}
                    onChange={(e) => setCandidates((list) => list.map((x, i) => (i === idx ? { ...x, date: e.target.value } : x)))}
                    className="input"
                  />
                  <input
                    value={c.note}
                    onChange={(e) => setCandidates((list) => list.map((x, i) => (i === idx ? { ...x, note: e.target.value } : x)))}
                    placeholder="备注"
                    className="input"
                  />
                </div>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <Link to={`/p/${id}/tracker`} className="btn-ghost text-xs">回面试台账</Link>
            <button type="button" onClick={applyTrack} disabled={saving || candidates.length === 0} className="btn-primary text-xs">
              {saving ? "写入中…" : "确认写入面试台账"}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Link to={`/p/${id}/radar`} className="btn-ghost text-xs">回实习雷达</Link>
          <button type="button" onClick={extractJd} disabled={saving || !rawText.trim()} className="btn-primary text-xs">
            {saving ? "提取中…" : "解析结构化 JD 并入雷达"}
          </button>
        </div>
      )}
    </div>
  );
}
