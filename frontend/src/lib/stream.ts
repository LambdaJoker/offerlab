// 浏览器本地引擎的 SSE 替身：接口与 EventSource 兼容（addEventListener/close/onerror）。
import { isWebDemo } from "./mode";

type Listener = (e: { data: string }) => void;

class DemoEventSource {
  onerror: ((e?: unknown) => void) | null = null;
  private listeners = new Map<string, Listener[]>();
  private closed = false;

  constructor(url: string) {
    void this.run(url);
  }

  addEventListener(name: string, fn: Listener): void {
    const list = this.listeners.get(name) || [];
    list.push(fn);
    this.listeners.set(name, list);
  }

  close(): void {
    this.closed = true;
  }

  private async run(url: string): Promise<void> {
    try {
      const wd = await import("../webdemo");
      if (this.closed) return;
      for await (const evt of wd.streamEvents(url)) {
        if (this.closed) return;
        for (const fn of this.listeners.get(evt.event) || []) fn({ data: JSON.stringify(evt.data) });
      }
    } catch {
      if (!this.closed) this.onerror?.();
    }
  }
}

export function openStream(url: string): EventSource {
  if (!isWebDemo) return new EventSource(url);
  return new DemoEventSource(url) as unknown as EventSource;
}