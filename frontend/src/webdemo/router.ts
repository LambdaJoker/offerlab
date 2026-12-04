// 在线版路由表：镜像 backend/app/api/* 的全部 REST 契约（路径/状态码/detail 形状一致）。
// 各资源域拆在 routes/ 下，本文件只做分发与会话查询。
import { get } from "./store";
import { interviewRoutes } from "./routes/interview";
import { grillRoutes } from "./routes/grill";
import { profileRoutes } from "./routes/profiles";
import { radarRoutes } from "./routes/radar";
import { trackerRoutes } from "./routes/tracker";
import { err, type Handler, type Res } from "./routes/shared";

export type { Res } from "./routes/shared";

const routes: [string, string, Handler][] = [
  ...profileRoutes,
  ...radarRoutes,
  ...trackerRoutes,
  ...grillRoutes,
  ...interviewRoutes,
];

export async function handle(method: string, url: string, body?: any): Promise<Res> {
  const u = new URL(url, "http://webdemo.local");
  const segs = u.pathname.split("/").filter(Boolean);
  for (const [m, pattern, fn] of routes) {
    if (m !== method) continue;
    const ps = pattern.split("/").filter(Boolean);
    if (ps.length !== segs.length) continue;
    const params: Record<string, string> = {};
    let match = true;
    for (let i = 0; i < ps.length; i++) {
      if (ps[i].startsWith(":")) params[ps[i].slice(1)] = decodeURIComponent(segs[i]);
      else if (ps[i] !== segs[i]) { match = false; break; }
    }
    if (!match) continue;
    return fn({ p: params, q: u.searchParams, body });
  }
  return err(404, `Not Found: ${method} ${u.pathname}`);
}

export function streamSessionId(url: string): { kind: string; id: string } | null {
  const u = new URL(url, "http://webdemo.local");
  const m = u.pathname.match(/^\/api\/(grill|interview)\/sessions\/([^/]+)\/stream$/);
  return m ? { kind: m[1], id: m[2] } : null;
}

export function sessionExists(kind: string, id: string): boolean {
  const table = kind === "grill" ? "grill_sessions" : "interview_sessions";
  return !!get(table, id);
}
