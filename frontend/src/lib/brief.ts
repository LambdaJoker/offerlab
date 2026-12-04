import { d10, rmeta, type DebriefItem, type Round, type Track } from "./tracker";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

export function buildBriefHtml(t: Track, r: Round, debriefs: DebriefItem[]): string {
  const same = debriefs
    .filter((d) => (d.company || "").trim().toLowerCase() === t.company.trim().toLowerCase())
    .sort((a, b) => Number(a.status === "done") - Number(b.status === "done"));
  const roundRows = [...t.rounds]
    .sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"))
    .map((x) => `<tr><td>${esc(x.name)}</td><td class="mono">${esc(x.date || "未定")}</td><td>${esc(rmeta(x.status).label)}</td><td>${esc(x.note || "—")}</td></tr>`)
    .join("");
  const meta = [
    ["公司", t.company], ["岗位", t.role || "—"], ["轮次", r.name],
    ["时间", r.date || "未定"], ["状态", rmeta(r.status).label], ["渠道", t.channel || "—"],
    ["投递日期", d10(t.applied_at) || "—"],
  ].map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("");
  const debriefBlock = same.length
    ? `<ul class="qs">${same.map((d) => `<li><span class="${d.status === "done" ? "done" : "open"}">${d.status === "done" ? "已补课" : "待补课"}</span>${esc(d.question)}</li>`).join("")}</ul>`
    : `<p class="empty">这个公司还没有复盘记录。面试后把答不上的题记到复盘页，下次上场自动出现在这里。</p>`;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" />
<title>面试速览卡 · ${esc(t.company)} · ${esc(r.name)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 28px 30px; color: #1d1d1f; font: 13px/1.6 -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; background: #fff; }
  .top { display: flex; align-items: baseline; justify-content: space-between; border-bottom: 2px solid #1d1d1f; padding-bottom: 8px; padding-right: 116px; }
  h1 { margin: 0; font-size: 20px; letter-spacing: -0.01em; }
  .sub { color: #6e6e73; font-size: 11px; }
  h2 { margin: 20px 0 8px; font-size: 13px; letter-spacing: 0.03em; color: #6e6e73; font-weight: 600; }
  .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px 18px; margin-top: 12px; }
  .kv { border-bottom: 1px solid #e8e8ed; padding-bottom: 4px; }
  .kv span { display: block; font-size: 10.5px; color: #86868b; }
  .kv b { font-weight: 600; font-size: 13.5px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th { text-align: left; color: #86868b; font-weight: 500; font-size: 10.5px; border-bottom: 1px solid #d2d2d7; padding: 4px 6px; }
  td { border-bottom: 1px solid #f0f0f2; padding: 5px 6px; vertical-align: top; }
  .mono { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 11.5px; }
  .note { white-space: pre-wrap; border-left: 3px solid #d2d2d7; padding: 2px 0 2px 10px; }
  .qs { margin: 0; padding-left: 0; list-style: none; }
  .qs li { padding: 5px 0; border-bottom: 1px dashed #e8e8ed; }
  .qs span { display: inline-block; min-width: 52px; margin-right: 8px; font-size: 10.5px; font-weight: 600; }
  .qs .open { color: #b7791f; }
  .qs .done { color: #1f8a4c; }
  .empty { color: #86868b; }
  .tip { margin-top: 18px; padding: 8px 10px; background: #f5f5f7; border-radius: 8px; font-size: 11.5px; color: #6e6e73; }
  footer { margin-top: 16px; border-top: 1px solid #e8e8ed; padding-top: 8px; font-size: 10.5px; color: #86868b; }
  .btn { position: fixed; top: 16px; right: 16px; border: 1px solid #d2d2d7; background: #fff; border-radius: 999px; padding: 7px 14px; font-size: 12px; cursor: pointer; }
  @media print { .btn { display: none; } body { padding: 0; } @page { margin: 14mm; } }
</style></head><body>
<button class="btn" onclick="window.print()">打印 / 存 PDF</button>
<div class="top"><h1>面试速览卡 · ${esc(t.company)}</h1><span class="sub">OfferLab · 生成于 ${esc(new Date().toLocaleString("zh-CN"))}</span></div>
<div class="grid">${meta}</div>
<h2>本轮备注</h2>
<p class="note">${esc(r.note || "本轮还没有写备注。面试前可补一句重点：会问什么、你要强调什么。")}</p>
<h2>轮次历程</h2>
<table><thead><tr><th>轮次</th><th>日期</th><th>状态</th><th>备注</th></tr></thead><tbody>${roundRows || `<tr><td colspan="4" class="empty">暂无轮次</td></tr>`}</tbody></table>
<h2>同公司复盘题</h2>
${debriefBlock}
${t.note ? `<h2>整体备注</h2><p class="note">${esc(t.note)}</p>` : ""}
<div class="tip">上场前：把上面的题各讲一遍，答案里带上具体数字、取舍理由和踩过的坑。</div>
<footer>本卡由 OfferLab 依据你在本机录入的台账与复盘数据生成，不含自动预测或外部补充；数据不离开本机浏览器。</footer>
</body></html>`;
}
