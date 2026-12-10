import { useEffect, useRef, useState, type DragEvent } from "react";
import { api } from "../../lib/api";
import { extractResumeAttachment } from "../../lib/resumeFileExtract";
import type { Resume } from "../../lib/types";
import { useResumeStore } from "../../store/resume";
import { toast } from "../../store/ui";
import { useFocusTrap } from "../useFocusTrap";

interface ParseResult {
  resume: Resume;
  mode: string;
  note: string;
}

interface Props {
  profileId?: string;
  title?: string;
  confirmLabel?: string;
  onConfirm: (resume: Resume) => Promise<boolean | void>;
  onClose: () => void;
}

const ACCEPT_EXT = ".pdf,.docx,.md,.markdown,.txt,.json,.png,.jpg,.jpeg,.webp";

const MODE_LABELS: Record<string, { label: string; cls: string }> = {
  llm: { label: "大模型精准拆解", cls: "bg-held/10 text-held" },
  vision_llm: { label: "多模态视觉识别", cls: "bg-accent/10 text-accent" },
  json: { label: "JSON 结构归一化", cls: "bg-info/10 text-info" },
  heuristic: { label: "本地离线规则提取", cls: "bg-grape/10 text-grape" },
};

export default function ResumeImportDialog({
  profileId = "",
  title = "导入简历（PDF / Word / 图片 / Markdown / JSON）",
  confirmLabel = "确认写入简历",
  onConfirm,
  onClose,
}: Props) {
  const clearErrors = useResumeStore((s) => s.clearErrors);
  const errors = useResumeStore((s) => s.fieldErrors);
  const [tab, setTab] = useState<"file" | "paste">("file");
  const [dragging, setDragging] = useState(false);
  const [fileLabel, setFileLabel] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [preview, setPreview] = useState<ParseResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, true, onClose);

  useEffect(() => () => clearErrors(), [clearErrors]);

  const parseAttachment = async (file: File) => {
    setParsing(true);
    setPreview(null);
    clearErrors();
    try {
      const ext = await extractResumeAttachment(file);
      setFileLabel(ext.fileLabel);
      const res = await api.post<ParseResult>("/resumes/parse", {
        text: ext.kind === "text" ? ext.text : "",
        images: ext.images,
        raw_json: ext.rawJson ?? null,
        profile_id: profileId,
      });
      setPreview(res);
      toast("已解析简历内容，请核对下方摘要后确认导入", { tone: "ok" });
    } catch (e) {
      toast((e as Error).message, { tone: "warn" });
    } finally {
      setParsing(false);
    }
  };

  const parseText = async () => {
    const raw = pasteText.trim();
    if (!raw) return;
    setParsing(true);
    setPreview(null);
    clearErrors();
    try {
      let rawJson: Record<string, unknown> | null = null;
      if (raw.startsWith("{")) {
        try {
          const obj = JSON.parse(raw);
          if (obj && typeof obj === "object" && !Array.isArray(obj)) {
            rawJson = obj as Record<string, unknown>;
          }
        } catch { /* 非 JSON，按纯文本/Markdown 解析 */ }
      }
      const res = await api.post<ParseResult>("/resumes/parse", {
        text: rawJson ? "" : raw,
        raw_json: rawJson,
        profile_id: profileId,
      });
      setPreview(res);
    } catch (e) {
      toast((e as Error).message, { tone: "warn" });
    } finally {
      setParsing(false);
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void parseAttachment(f);
  };

  const confirm = async () => {
    if (!preview) return;
    setApplying(true);
    try {
      const res = await onConfirm(preview.resume);
      if (res !== false) onClose();
    } catch (e) {
      toast((e as Error).message, { tone: "warn" });
    } finally {
      setApplying(false);
    }
  };

  const r = preview?.resume;
  const bulletTotal = r
    ? r.projects.reduce((a, p) => a + p.bullets.length, 0) + r.experience.reduce((a, e) => a + e.bullets.length, 0)
    : 0;
  const badge = preview ? MODE_LABELS[preview.mode] || MODE_LABELS.heuristic : null;

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="card rise max-h-[90dvh] w-full max-w-2xl space-y-4 overflow-y-auto p-5 outline-none"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
          <div className="flex items-center gap-2">
            <div className="seg">
              <button type="button" onClick={() => setTab("file")} className={`seg-item ${tab === "file" ? "active" : ""}`}>
                上传附件
              </button>
              <button type="button" onClick={() => setTab("paste")} className={`seg-item ${tab === "paste" ? "active" : ""}`}>
                粘贴文本 / JSON
              </button>
            </div>
            <button type="button" onClick={onClose} aria-label="关闭导入弹窗" className="px-1 text-muted hover:text-ink">✕</button>
          </div>
        </div>

        {tab === "file" ? (
          <div
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            onClick={() => fileRef.current?.click()}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition ${
              dragging ? "border-accent bg-accent/10" : "border-line bg-bg/60 hover:border-accent/60 hover:bg-bg"
            }`}
          >
            <input
              ref={fileRef}
              type="file"
              accept={ACCEPT_EXT}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void parseAttachment(f);
                e.currentTarget.value = "";
              }}
            />
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent/10 text-lg text-accent">📄</span>
            <p className="mt-3 text-sm font-semibold text-ink">
              {parsing ? "正在提取并结构化简历…" : fileLabel || "点击选择或拖拽简历文件到这里"}
            </p>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-muted">
              支持 PDF（含文字版离线提取、扫描版转图像识别）、Word（.docx）、Markdown / 纯文本、简历截图（PNG / JPG / WebP）及 OfferLab / JSON Resume 文件。文件仅在本机处理。
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            <textarea
              rows={9}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={"直接粘贴 Markdown / 纯文本简历，或粘贴 OfferLab / JSON Resume 的 JSON 内容…\n\n例如：\n# 张三\n求职意向：AI 应用开发工程师\n## 教育经历\n某某大学 本科 计算机科学 2023.09 - 2027.06"}
              className="input w-full resize-y font-mono text-xs"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-muted">自动识别纯文本、Markdown 章节或 JSON 结构</span>
              <button type="button" onClick={parseText} disabled={parsing || !pasteText.trim()} className="btn-soft text-xs">
                {parsing ? "解析中…" : "解析预览"}
              </button>
            </div>
          </div>
        )}

        {r && preview && (
          <div className="subcard space-y-2.5 border border-held/30 bg-held/[0.04] p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-ink">{r.basics.name}</span>
                {r.basics.label && <span className="text-muted">· {r.basics.label}</span>}
              </div>
              {badge && (
                <span className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${badge.cls}`}>
                  {badge.label}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2 text-[11.5px] text-muted">
              <span className="tag">教育 {r.education.length} 段</span>
              <span className="tag">技能 {r.skills.length} 项</span>
              <span className="tag">项目 {r.projects.length} 个</span>
              <span className="tag">实习/工作 {r.experience.length} 段</span>
              <span className="tag">可拷打条目 {bulletTotal + r.skills.length} 条</span>
            </div>
            {r.skills.length > 0 && (
              <p className="truncate text-[11px] text-muted">
                识别技能：{r.skills.slice(0, 8).map((s) => s.name).join("、")}
              </p>
            )}
            <p className="text-[11px] text-muted">{preview.note}</p>
          </div>
        )}

        {errors.length > 0 && (
          <div className="rounded-xl border border-seal/30 bg-seal/5 p-3 text-xs text-seal">
            <div className="font-semibold">字段校验提示</div>
            <ul className="mt-1 space-y-0.5 font-mono">
              {errors.map((e, i) => <li key={i}>{e.loc.join(".")} → {e.msg}</li>)}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line/50 pt-3">
          <button type="button" onClick={onClose} className="btn-ghost text-xs">取消</button>
          <button
            type="button"
            onClick={confirm}
            disabled={!preview || parsing || applying}
            className="btn-primary text-xs"
          >
            {applying ? "导入中…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
