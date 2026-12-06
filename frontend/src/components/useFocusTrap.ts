import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const trapStack: HTMLElement[] = [];

// 弹窗打开时把 Tab 圈在最顶层弹窗内部，Esc 只关最顶层，关闭后焦点回到触发元素
export function useFocusTrap(ref: RefObject<HTMLElement | null>, active: boolean, onEscape?: () => void) {
  const escRef = useRef(onEscape);
  useEffect(() => { escRef.current = onEscape; });

  useEffect(() => {
    if (!active) return;
    const node = ref.current;
    if (!node) return;
    trapStack.push(node);
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const items = () =>
      Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0);

    if (!node.contains(document.activeElement)) items()[0]?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (trapStack[trapStack.length - 1] !== node) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        e.stopImmediatePropagation?.();
        escRef.current?.();
        return;
      }
      if (e.key !== "Tab") return;
      const list = items();
      if (!list.length) { e.preventDefault(); return; }
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !node.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !node.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      const idx = trapStack.lastIndexOf(node);
      if (idx >= 0) trapStack.splice(idx, 1);
      document.removeEventListener("keydown", onKey, true);
      prev?.focus?.();
    };
  }, [active, ref]);
}
