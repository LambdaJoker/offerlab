import { create } from "zustand";

export type Tone = "info" | "ok" | "warn";

export interface Toast {
  id: number;
  msg: string;
  tone: Tone;
  undo?: () => void;
}

export interface ConfirmRequest {
  title: string;
  body: string;
  confirmLabel?: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}

interface UiState {
  toasts: Toast[];
  confirm: ConfirmRequest | null;
  toast: (msg: string, opts?: { tone?: Tone; undo?: () => void }) => void;
  dismiss: (id: number) => void;
  ask: (req: Omit<ConfirmRequest, "resolve">) => Promise<boolean>;
  answer: (ok: boolean) => void;
}

let seq = 0;
const timers = new Map<number, number>();

export const useUiStore = create<UiState>((set, get) => ({
  toasts: [],
  confirm: null,
  toast: (msg, opts) => {
    const id = ++seq;
    const t: Toast = { id, msg, tone: opts?.tone ?? "info", undo: opts?.undo };
    set((s) => ({ toasts: [...s.toasts.slice(-2), t] }));
    timers.set(id, window.setTimeout(() => get().dismiss(id), opts?.undo ? 7000 : 3600));
  },
  dismiss: (id) => {
    window.clearTimeout(timers.get(id));
    timers.delete(id);
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
  ask: (req) => new Promise<boolean>((resolve) => set({ confirm: { ...req, resolve } })),
  answer: (ok) => {
    const c = get().confirm;
    set({ confirm: null });
    c?.resolve(ok);
  },
}));

export const toast = (msg: string, opts?: { tone?: Tone; undo?: () => void }) =>
  useUiStore.getState().toast(msg, opts);
export const ask = (req: Omit<ConfirmRequest, "resolve">) => useUiStore.getState().ask(req);