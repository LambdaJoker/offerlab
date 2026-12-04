import { Component, type ErrorInfo, type ReactNode } from "react";

export default class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[OfferLab] render failed", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg px-4">
        <div className="card w-full max-w-md p-6 text-center">
          <h1 className="text-lg font-semibold tracking-tight">页面加载失败</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            可能是刚发布了新版本，旧缓存里的文件已失效。刷新一次通常就能恢复；若仍失败，回档案馆重新进入。
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button type="button" onClick={() => window.location.reload()} className="btn-primary">刷新页面</button>
            <a href="/hall" className="btn-ghost">回档案馆</a>
          </div>
        </div>
      </div>
    );
  }
}
