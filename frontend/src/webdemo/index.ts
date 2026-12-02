// 在线演示版入口：REST 走内存路由表，SSE 走事件队列（数据只存访客浏览器 localStorage）。
import { chatStream, helloMsgs, utterance } from "./llm";
import { subscribe, type Evt } from "./manager";
import { handle, sessionExists, streamSessionId, type Res } from "./router";
import { init } from "./store";

export type { Res };

export async function webdemoRequest(method: string, fullPath: string, body?: any): Promise<Res> {
  await init();
  return handle(method, fullPath, body);
}

export async function* streamEvents(url: string): AsyncGenerator<Evt> {
  await init();
  const path = new URL(url, "http://webdemo.local").pathname;
  if (path === "/api/llm/hello") {
    for await (const text of utterance("你好，我是 OfferLab 的 AI 面试官。你的简历，我来审。", (cfg) => chatStream(cfg, helloMsgs()))) {
      yield { event: "token", data: { text } };
    }
    yield { event: "done", data: {} };
    return;
  }
  const s = streamSessionId(url);
  if (!s || !sessionExists(s.kind, s.id)) throw new Error("stream session not found");
  yield* subscribe(s.id);
}