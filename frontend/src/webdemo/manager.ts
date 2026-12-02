// 事件队列 + mock 流式（移植自 grill/manager.py 与 llm/client.py 的 mock 分支）。
export interface Evt { event: string; data: Record<string, any> }

interface Queue { buf: Evt[]; waiter: ((e: Evt) => void) | null; ended: boolean }
const queues = new Map<string, Queue>();

function q(id: string): Queue {
  let cur = queues.get(id);
  if (!cur) {
    cur = { buf: [], waiter: null, ended: false };
    queues.set(id, cur);
  }
  return cur;
}

export function push(id: string, event: string, data: Record<string, any>): void {
  const cur = q(id);
  if (cur.waiter) {
    const w = cur.waiter;
    cur.waiter = null;
    w({ event, data });
  } else {
    cur.buf.push({ event, data });
  }
  if (event === "session_end") cur.ended = true;
}

export async function* subscribe(id: string): AsyncGenerator<Evt> {
  const cur = q(id);
  for (;;) {
    if (cur.buf.length) {
      const e = cur.buf.shift()!;
      yield e;
      if (e.event === "session_end") return;
      continue;
    }
    if (cur.ended) return;
    const e = await new Promise<Evt>((resolve) => {
      cur.waiter = resolve;
      window.setTimeout(() => {
        if (cur.waiter === resolve) {
          cur.waiter = null;
          resolve({ event: "ping", data: {} });
        }
      }, 15000);
    });
    if (e.event === "ping") continue;
    yield e;
    if (e.event === "session_end") return;
  }
}

export function drop(id: string): void {
  queues.delete(id);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function* streamMock(text: string): AsyncGenerator<string> {
  for (let i = 0; i < text.length; i += 6) {
    yield text.slice(i, i + 6);
    await sleep(20);
  }
}