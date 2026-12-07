import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { isWebDemo } from "../../lib/mode";
import type { SyncCandidate } from "../../lib/trackParser";
import { toast } from "../../store/ui";
import BookmarkletCard from "../automation/BookmarkletCard";

export type SyncTab = "notice" | "email" | "bookmarklet";

interface ImapPreset {
  label: string;
  host: string;
  port: number;
  ssl: boolean;
  hint: string;
}

interface ImapConfig {
  preset: string;
  host: string;
  port: number;
  ssl: boolean;
  username: string;
  folder: string;
  days: number;
  has_password: boolean;
  last_sync_at: string | null;
  last_error: string;
  presets: Record<string, ImapPreset>;
}

interface Props {
  profileId: string;
  initialTab?: SyncTab;
  onSynced: () => Promise<void> | void;
  onClose: () => void;
}

const ROUND_OPTIONS = ["简历", "测评", "笔试", "一面", "二面", "三面", "HR面"];
const RSTATUS_OPTIONS = [
  { id: "scheduled", label: "已约" },
  { id: "pending", label: "等反馈" },
  { id: "passed", label: "通过" },
  { id: "failed", label: "挂了" },
] as const;

export default function SyncNoticePanel({ profileId, initialTab = "notice", onSynced, onClose }: Props) {
  const [tab, setTab] = useState<SyncTab>(initialTab);
  const [noticeText, setNoticeText] = useState("");
  const [parsing, setParsing] = useState(false);

  const [imap, setImap] = useState<ImapConfig | null>(null);
  const [password, setPassword] = useState("");
  const [testingImap, setTestingImap] = useState(false);
  const [syncingImap, setSyncingImap] = useState(false);

  const [items, setItems] = useState<(SyncCandidate & { checked: boolean })[]>([]);
  const [applying, setApplying] = useState(false);

  useEffect(() => { setTab(initialTab); }, [initialTab]);

  useEffect(() => {
    if (tab !== "email") return;
    api.get<ImapConfig>("/automation/imap").then(setImap).catch(() => {});
  }, [tab]);

  const toReview = (rawList: SyncCandidate[]) => {
    setItems(rawList.map((x) => ({ ...x, checked: true })));
  };

  const parseNotice = async () => {
    if (!noticeText.trim()) return;
    setParsing(true);
    try {
      const res = await api.post<{ items: SyncCandidate[] }>(`/profiles/${profileId}/tracks/parse-notice`, {
        text: noticeText,
      });
      toReview(res.items || []);
      toast(`已识别 ${res.items?.length || 0} 条投递动态，请在下方确认写入`, { tone: "ok" });
    } catch (e) {
      toast(`解析失败：${(e as Error).message}`, { tone: "warn" });
    } finally {
      setParsing(false);
    }
  };

  const onReadEml = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setNoticeText(text.slice(0, 12000));
    toast(`已载入文件「${file.name}」，点「智能解析」即可提取轮次与时间`, { tone: "info" });
  };

  const saveImap = async (): Promise<boolean> => {
    if (!imap) return false;
    try {
      const saved = await api.put<ImapConfig>("/automation/imap", {
        preset: imap.preset,
        host: imap.host,
        port: Number(imap.port) || 993,
        ssl: imap.ssl,
        username: imap.username,
        password: password || undefined,
        folder: imap.folder || "INBOX",
        days: Number(imap.days) || 14,
      });
      setImap(saved);
      setPassword("");
      toast("IMAP 邮箱配置已仅保存到本机", { tone: "ok" });
      return true;
    } catch (e) {
      toast((e as Error).message, { tone: "warn" });
      return false;
    }
  };

  const testImap = async () => {
    if (!imap) return;
    setTestingImap(true);
    try {
      const res = await api.post<{ ok: boolean; message: string }>("/automation/imap/test", {
        preset: imap.preset,
        host: imap.host,
        port: Number(imap.port) || 993,
        ssl: imap.ssl,
        username: imap.username,
        password: password || undefined,
        folder: imap.folder || "INBOX",
        days: Number(imap.days) || 14,
      });
      toast(res.message, { tone: "ok" });
    } catch (e) {
      toast((e as Error).message, { tone: "warn" });
    } finally {
      setTestingImap(false);
    }
  };

  const scanEmails = async () => {
    if (!imap) return;
    setSyncingImap(true);
    try {
      if (imap.username.trim() && (password.trim() || !imap.has_password)) {
        const okSave = await saveImap();
        if (!okSave) return;
      }
      const res = await api.post<{ scanned: number; suggestions: SyncCandidate[] }>(
        `/profiles/${profileId}/tracks/sync-email`,
        { days: imap.days },
      );
      toReview(res.suggestions || []);
      if (!res.suggestions?.length) {
        toast(`已只读扫描最近 ${res.scanned} 封邮件，未发现新增面试/笔试/Offer 通知`, { tone: "info" });
      } else {
        toast(`从 ${res.scanned} 封邮件中筛出 ${res.suggestions.length} 条投递动态`, { tone: "ok" });
      }
    } catch (e) {
      toast((e as Error).message, { tone: "warn" });
    } finally {
      setSyncingImap(false);
    }
  };

  const applySelected = async () => {
    const selected = items.filter((x) => x.checked && x.company.trim());
    if (!selected.length) {
      toast("请至少勾选一条带公司名的记录", { tone: "warn" });
      return;
    }
    setApplying(true);
    try {
      const res = await api.post<{ created: number; updated: number }>(
        `/profiles/${profileId}/tracks/apply-sync`,
        { items: selected },
      );
      setItems([]);
      setNoticeText("");
      await onSynced();
      toast(`已更新面试台账：新增 ${res.created} 条，合并轮次 ${res.updated} 条`, { tone: "ok" });
    } catch (e) {
      toast(`写入失败：${(e as Error).message}`, { tone: "warn" });
    } finally {
      setApplying(false);
    }
  };

  const checkedCount = items.filter((x) => x.checked).length;

  return (
    <div className="card space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold">自动同步投递状态</h2>
          <div className="seg">
            <button type="button" onClick={() => setTab("notice")} className={`seg-item ${tab === "notice" ? "active" : ""}`}>
              通知文本 / .eml 解析
            </button>
            <button type="button" onClick={() => setTab("email")} className={`seg-item ${tab === "email" ? "active" : ""}`}>
              邮箱 IMAP 同步
            </button>
            <button type="button" onClick={() => setTab("bookmarklet")} className={`seg-item ${tab === "bookmarklet" ? "active" : ""}`}>
              网页采集小书签
            </button>
          </div>
        </div>
        <button type="button" onClick={onClose} className="btn-ghost px-2.5 py-1 text-xs">收起</button>
      </div>

      {tab === "notice" && (
        <div className="space-y-2.5 text-xs">
          <p className="text-muted">
            直接粘贴微信/短信/邮件/牛客/Boss直聘收到的约面、笔试、感谢信或 Offer 通知（多条可用 <code className="rounded bg-bg px-1">---</code> 分隔），自动识别公司、岗位、轮次与日期，并匹配已有台账增量合并。
          </p>
          <textarea
            value={noticeText}
            onChange={(e) => setNoticeText(e.target.value)}
            rows={4}
            placeholder="例如：【字节跳动】同学你好，诚挚邀请您参加 AI应用开发实习生一面，面试时间：2026年12月9日 14:30，腾讯会议号 123-456-789。"
            className="input w-full resize-y text-xs"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={parseNotice} disabled={parsing || !noticeText.trim()} className="btn-primary text-xs">
              {parsing ? "解析中…" : "✨ 智能识别"}
            </button>
            <label className="btn-soft cursor-pointer text-xs">
              上传 .eml / .txt 文件
              <input type="file" accept=".eml,.txt,.ics" onChange={(e) => onReadEml(e.target.files?.[0])} className="hidden" />
            </label>
            <button
              type="button"
              onClick={() => setNoticeText("【腾讯】同学你好，感谢您参加 AI原生开发工程师 一面，恭喜通过进入二面，面试时间 2026-12-10 15:00。\n---\n感谢您关注美团校园招聘！很遗憾地通知您，您的背景与 后端开发实习生 暂不匹配，流程已结束。")}
              className="btn-ghost text-xs"
            >
              填入示例通知
            </button>
          </div>
        </div>
      )}

      {tab === "email" && (
        <div className="space-y-3 text-xs">
          {isWebDemo ? (
            <div className="rounded-xl border border-warn/30 bg-warn/5 p-3 text-muted">
              <div className="font-semibold text-warn">在线演示版不包含后端 IMAP 代理</div>
              <p className="mt-1">
                纯前端无法直连 QQ / 163 / Gmail 的 IMAP 服务器。在当前演示版中，你可以切换到左边「通知文本 / .eml 解析」粘入邮件内容或 .eml 文件，或使用「网页采集小书签」；运行本地 FastAPI 完整版即可启用只读 IMAP 自动扫描。
              </p>
            </div>
          ) : imap && (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-muted">常用邮箱预设：</span>
                {Object.entries(imap.presets || {}).map(([k, p]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setImap({ ...imap, preset: k, host: p.host, port: p.port, ssl: p.ssl })}
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${imap.preset === k ? "border-accent bg-accent/10 text-accent" : "border-line bg-bg text-muted hover:text-ink"}`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              {imap.presets?.[imap.preset]?.hint && (
                <p className="text-[11px] text-muted">{imap.presets[imap.preset].hint} · 全程只读 BODY.PEEK[]，绝不标已读或删邮件；授权码仅留本机，不随 JSON 备份导出。</p>
              )}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                <label className="text-[11px] text-muted">
                  IMAP 服务器
                  <input value={imap.host} onChange={(e) => setImap({ ...imap, host: e.target.value })} className="input mt-1 w-full" />
                </label>
                <label className="text-[11px] text-muted">
                  端口
                  <input type="number" value={imap.port} onChange={(e) => setImap({ ...imap, port: Number(e.target.value) })} className="input mt-1 w-full" />
                </label>
                <label className="text-[11px] text-muted">
                  邮箱账号
                  <input value={imap.username} onChange={(e) => setImap({ ...imap, username: e.target.value })} placeholder="name@qq.com" className="input mt-1 w-full" />
                </label>
                <label className="text-[11px] text-muted">
                  IMAP 授权码
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={imap.has_password ? "已保存（留空沿用）" : "输入专用授权码"}
                    className="input mt-1 w-full"
                  />
                </label>
                <label className="text-[11px] text-muted">
                  扫描最近天数
                  <select value={imap.days} onChange={(e) => setImap({ ...imap, days: Number(e.target.value) })} className="input mt-1 w-full">
                    <option value={7}>最近 7 天</option>
                    <option value={14}>最近 14 天</option>
                    <option value={30}>最近 30 天</option>
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={saveImap} className="btn-soft text-xs">保存配置</button>
                <button type="button" onClick={testImap} disabled={testingImap} className="btn-soft text-xs">
                  {testingImap ? "测试中…" : "测试只读连接"}
                </button>
                <button type="button" onClick={scanEmails} disabled={syncingImap} className="btn-primary text-xs">
                  {syncingImap ? "扫描中…" : "扫描招聘邮件"}
                </button>
                {imap.last_sync_at && (
                  <span className="ml-auto text-[11px] text-muted">上次扫描：{imap.last_sync_at.slice(0, 16).replace("T", " ")}</span>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {tab === "bookmarklet" && <BookmarkletCard profileId={profileId} mode="track" />}

      {items.length > 0 && (
        <div className="space-y-2.5 border-t border-line/50 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold">待确认同步列表（已勾 {checkedCount} / {items.length} 条）</span>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setItems([])} className="btn-ghost text-xs">清空</button>
              <button type="button" onClick={applySelected} disabled={applying || checkedCount === 0} className="btn-primary text-xs">
                {applying ? "写入中…" : `确认写入台账 (${checkedCount})`}
              </button>
            </div>
          </div>
          <div className="space-y-2">
            {items.map((it, idx) => (
              <div key={idx} className="subcard grid grid-cols-2 gap-2 p-3 text-xs sm:grid-cols-6">
                <div className="col-span-2 flex items-center gap-2 sm:col-span-6">
                  <input
                    type="checkbox"
                    checked={it.checked}
                    onChange={(e) => setItems((list) => list.map((x, i) => (i === idx ? { ...x, checked: e.target.checked } : x)))}
                  />
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${it.matched_track_id ? "bg-accent/10 text-accent" : "bg-held/10 text-held"}`}>
                    {it.matched_track_id ? `合并到 · ${it.matched_company}` : "新建公司"}
                  </span>
                  <span className="truncate text-[11px] text-muted" title={it.raw_snippet}>{it.subject || it.raw_snippet}</span>
                </div>
                <input
                  value={it.company}
                  onChange={(e) => setItems((list) => list.map((x, i) => (i === idx ? { ...x, company: e.target.value } : x)))}
                  placeholder="公司 *"
                  className="input"
                />
                <input
                  value={it.role}
                  onChange={(e) => setItems((list) => list.map((x, i) => (i === idx ? { ...x, role: e.target.value } : x)))}
                  placeholder="岗位"
                  className="input"
                />
                <select
                  value={it.round_name}
                  onChange={(e) => setItems((list) => list.map((x, i) => (i === idx ? { ...x, round_name: e.target.value } : x)))}
                  className="input"
                >
                  {ROUND_OPTIONS.map((rn) => <option key={rn} value={rn}>{rn}</option>)}
                </select>
                <select
                  value={it.round_status}
                  onChange={(e) => setItems((list) => list.map((x, i) => (i === idx ? { ...x, round_status: e.target.value as SyncCandidate["round_status"] } : x)))}
                  className="input"
                >
                  {RSTATUS_OPTIONS.map((rs) => <option key={rs.id} value={rs.id}>{rs.label}</option>)}
                </select>
                <input
                  type="date"
                  value={it.date}
                  onChange={(e) => setItems((list) => list.map((x, i) => (i === idx ? { ...x, date: e.target.value } : x)))}
                  className="input"
                />
                <input
                  value={it.note}
                  onChange={(e) => setItems((list) => list.map((x, i) => (i === idx ? { ...x, note: e.target.value } : x)))}
                  placeholder="备注"
                  className="input"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
