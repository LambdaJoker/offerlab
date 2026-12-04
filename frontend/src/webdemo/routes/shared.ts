import { get, type Row } from "../store";

export interface Res { status: number; body?: any; detail?: any }
export const ok = (body: any, status = 200): Res => ({ status, body });
export const err = (status: number, detail: any): Res => ({ status, detail });

export type Ctx = { p: Record<string, string>; q: URLSearchParams; body: any };
export type Handler = (c: Ctx) => Res | Promise<Res>;

export function profileOr404(pid: string): Row | Res {
  const p = get("profiles", pid);
  return p ?? err(404, `档案不存在: ${pid}`);
}
export const isErr = (x: Row | Res): x is Res => "status" in x && !("id" in x);
