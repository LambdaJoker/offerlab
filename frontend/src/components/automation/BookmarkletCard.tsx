import { useState } from "react";
import { buildBookmarkletHref } from "../../lib/trackParser";
import { toast } from "../../store/ui";

interface Props {
  profileId: string;
  mode?: "auto" | "jd" | "track";
  title?: string;
  onClose?: () => void;
}

export default function BookmarkletCard({ profileId, mode = "auto", title = "网页采集小书签（适合 Boss直聘 / 大厂官网进度页）", onClose }: Props) {
  const [copied, setCopied] = useState(false);
  const href = buildBookmarkletHref(window.location.origin, profileId, mode);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(href);
      setCopied(true);
      toast("已复制小书签代码，新建浏览器书签粘贴到「网址/URL」即可使用", { tone: "ok" });
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      toast("复制失败，请手动选中下方文本框内容复制", { tone: "warn" });
    }
  };

  return (
    <div className="subcard border border-accent/25 bg-accent/[0.04] p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold text-ink">
          <span>📖 {title}</span>
          <span className="rounded-full bg-held/10 px-2 py-0.5 text-[10px] font-medium text-held">零风控 · 不碰登录态</span>
        </div>
        {onClose && (
          <button type="button" onClick={onClose} className="text-[11px] text-muted transition hover:text-ink">收起</button>
        )}
      </div>
      <p className="mt-1.5 leading-relaxed text-muted">
        只在你已经登录的浏览器标签页（如 Boss直聘沟通/面试页、字节/美团网申进度页、具体岗位详情页）点击书签运行，仅读取当前页面正文并带回 OfferLab，绝不上传 Cookie 或账号密码。
      </p>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="rounded-lg border border-line/60 bg-bg/70 px-3 py-2">
          <div className="font-medium text-ink">1. 添加到书签栏</div>
          <p className="mt-0.5 text-[11px] text-muted">在浏览器书签栏右键「添加网页」，名称写 OfferLab，网址粘贴下面代码。</p>
        </div>
        <div className="rounded-lg border border-line/60 bg-bg/70 px-3 py-2">
          <div className="font-medium text-ink">2. 在目标页面点一下</div>
          <p className="mt-0.5 text-[11px] text-muted">打开任意岗位 JD 页或面试/投递状态页后点击该书签。</p>
        </div>
        <div className="rounded-lg border border-line/60 bg-bg/70 px-3 py-2">
          <div className="font-medium text-ink">3. 自动识别入库</div>
          <p className="mt-0.5 text-[11px] text-muted">会自动打开导入确认页；若浏览器拦截弹窗，代码已复制剪贴板，回来粘贴即可。</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={copyCode} className="btn-primary text-xs">
          {copied ? "✓ 已复制书签代码" : "复制小书签代码"}
        </button>
        <input
          type="text"
          readOnly
          value={href}
          aria-label="小书签脚本代码"
          onFocus={(e) => e.currentTarget.select()}
          className="input min-w-0 flex-1 font-mono text-[10px] text-muted"
        />
      </div>
    </div>
  );
}
