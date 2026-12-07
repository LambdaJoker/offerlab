import { useState } from "react";
import { api } from "../../lib/api";
import { isWebDemo } from "../../lib/mode";
import { toast } from "../../store/ui";
import BookmarkletCard from "../automation/BookmarkletCard";

export interface JdSchedule {
  enabled: boolean;
  interval_hours: number;
  query: string;
  sources: string[];
  last_run_at: string | null;
  last_added: number;
  last_updated: number;
  last_error: string;
}

interface Props {
  profileId: string;
  schedule: JdSchedule | null;
  pickedSources: string[];
  showBookmarklet: boolean;
  onToggleBookmarklet: () => void;
  onScheduleSaved: (next: JdSchedule) => void;
  onFillPaste: (rawText: string) => void;
  onAdopted: (jdId: string) => Promise<void> | void;
}

export default function PoolAutomationBar({
  profileId,
  schedule,
  pickedSources,
  showBookmarklet,
  onToggleBookmarklet,
  onScheduleSaved,
  onFillPaste,
  onAdopted,
}: Props) {
  const [urlInput, setUrlInput] = useState("");
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [urlError, setUrlError] = useState<{ reason: string; hint?: string } | null>(null);
  const [showSched, setShowSched] = useState(false);
  const [schedDraft, setSchedDraft] = useState<JdSchedule | null>(null);
  const [savingSched, setSavingSched] = useState(false);

  const openSched = () => {
    if (!showSched) {
      setSchedDraft(
        schedule || {
          enabled: false,
          interval_hours: 12,
          query: "ai llm agent",
          sources: pickedSources,
          last_run_at: null,
          last_added: 0,
          last_updated: 0,
          last_error: "",
        },
      );
    }
    setShowSched((v) => !v);
  };

  const fetchByUrl = async (adoptNow: boolean) => {
    const url = urlInput.trim();
    if (!url) return;
    setFetchingUrl(true);
    setUrlError(null);
    try {
      const res = await api.post<{
        ok: boolean;
        raw_text?: string;
        jd_id?: string;
        reason?: string;
        hint?: string;
      }>("/jd-pool/fetch-url", {
        url,
        profile_id: profileId,
        adopt: adoptNow,
      });
      if (!res.ok) {
        setUrlError({ reason: res.reason || "无法抓取该链接", hint: res.hint });
        return;
      }
      if (adoptNow && res.jd_id) {
        setUrlInput("");
        await onAdopted(res.jd_id);
        toast("已从链接抓到 JD 并解析入雷达", { tone: "ok" });
      } else if (res.raw_text) {
        setUrlInput("");
        onFillPaste(res.raw_text);
        toast("已抓取正文并填入下方粘贴区", { tone: "ok" });
      }
    } catch (e) {
      setUrlError({ reason: (e as Error).message });
    } finally {
      setFetchingUrl(false);
    }
  };

  const saveSched = async () => {
    if (!schedDraft) return;
    setSavingSched(true);
    try {
      const saved = await api.put<JdSchedule>("/jd-pool/schedule", {
        enabled: schedDraft.enabled,
        interval_hours: schedDraft.interval_hours,
        query: schedDraft.query,
        sources: pickedSources.length ? pickedSources : schedDraft.sources,
      });
      onScheduleSaved(saved);
      toast(saved.enabled ? `已启用每 ${saved.interval_hours} 小时自动巡检抓池` : "已暂停自动定时巡检", { tone: "ok" });
    } catch (e) {
      toast((e as Error).message, { tone: "warn" });
    } finally {
      setSavingSched(false);
    }
  };

  return (
    <div className="mt-3 space-y-2.5 border-t border-line/50 pt-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="shrink-0 font-medium text-ink">单条链接抓 JD：</span>
        <input
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="粘贴公开岗位详情页 URL（https://...）"
          className="input min-w-0 flex-1 sm:max-w-md"
        />
        <button type="button" onClick={() => fetchByUrl(true)} disabled={fetchingUrl || !urlInput.trim()} className="btn-soft text-xs">
          {fetchingUrl ? "抓取中…" : "抓取并进雷达"}
        </button>
        <button type="button" onClick={() => fetchByUrl(false)} disabled={fetchingUrl || !urlInput.trim()} className="btn-ghost text-xs">
          抓到粘贴框
        </button>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={openSched} className="btn-soft text-xs">
            ⏰ 定时巡检{schedule?.enabled ? `（每${schedule.interval_hours}h开启）` : ""}
          </button>
          <button type="button" onClick={onToggleBookmarklet} className="btn-soft text-xs">
            📖 {showBookmarklet ? "收起小书签" : "网页采集小书签"}
          </button>
        </div>
      </div>

      {urlError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warn/30 bg-warn/5 px-3 py-2 text-[11px]">
          <div>
            <b className="text-warn">链接未抓通：</b>
            <span className="text-muted">{urlError.reason}</span>
            {urlError.hint && <span className="ml-1 text-muted">{urlError.hint}</span>}
          </div>
          {!showBookmarklet && (
            <button type="button" onClick={onToggleBookmarklet} className="btn-soft text-[11px]">用小书签采集 →</button>
          )}
        </div>
      )}

      {showSched && schedDraft && (
        <div className="subcard space-y-2.5 p-3.5 text-xs">
          {isWebDemo ? (
            <p className="text-muted">
              在线演示版运行在纯静态浏览器内，没有后端后台常驻协程来执行定时任务与跨域抓取；需要自动定时巡检可在本地运行 FastAPI 完整版，当前可直接用「网页采集小书签」从 Boss直聘 / 官网随手收 JD。
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-ink">
                  <input
                    type="checkbox"
                    checked={schedDraft.enabled}
                    onChange={(e) => setSchedDraft({ ...schedDraft, enabled: e.target.checked })}
                  />
                  启用后台自动定时抓 JD
                </label>
                <div className="seg">
                  {[6, 12, 24].map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => setSchedDraft({ ...schedDraft, interval_hours: h })}
                      className={`seg-item ${schedDraft.interval_hours === h ? "active" : ""}`}
                    >
                      每 {h} 小时
                    </button>
                  ))}
                </div>
                <input
                  value={schedDraft.query}
                  onChange={(e) => setSchedDraft({ ...schedDraft, query: e.target.value })}
                  placeholder="巡检关键词（如 ai llm agent）"
                  className="input w-56"
                />
                <button type="button" onClick={saveSched} disabled={savingSched} className="btn-primary text-xs">
                  {savingSched ? "保存中…" : "保存计划"}
                </button>
                <span className="text-[11px] text-muted">
                  将使用上方勾选的 {pickedSources.length || "全部"} 个公开来源
                </span>
              </div>
              {schedule?.last_run_at && (
                <p className="text-[11px] text-muted">
                  最近巡检：{schedule.last_run_at.slice(0, 16).replace("T", " ")} · 新增 {schedule.last_added} 条 / 更新 {schedule.last_updated} 条
                  {schedule.last_error ? ` · 异常：${schedule.last_error}` : ""}
                </p>
              )}
            </>
          )}
        </div>
      )}

      {showBookmarklet && (
        <BookmarkletCard
          profileId={profileId}
          mode="jd"
          title="雷达 JD 采集小书签（专为 Boss直聘 / 字节 / 美团等需登录站点）"
          onClose={onToggleBookmarklet}
        />
      )}
    </div>
  );
}
