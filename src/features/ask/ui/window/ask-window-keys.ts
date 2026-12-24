/** The Ask window's keys anywhere on its page: left and right page, up and down scroll, a number picks, Enter sends, Escape leaves; a field keeps its own keys. */

import { useEffect, useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import type { AskWindowFrame } from "../../../../io/chat/tools/run/settings-request-frame";
import type { AskCardHandle } from "../card/ask-card";
import { waiting } from "./ask-window-store";

export interface AskKeys {
  /** The shown page's frame. */
  frame: AskWindowFrame | undefined;
  /** The shown Ask's card handle as it stands at the key; absent on a request. */
  card(): AskCardHandle | undefined;
  /** Lets the shown card consume Escape before the window dismisses or defers. */
  onEscape?(): boolean;
  go(step: number): void;
  /** Scrolls the shown card `step` steps down. */
  scroll(step: number): void;
  later(): void;
  dismiss(id: string): void;
}

export function useAskKeys(doc: Document, keys: AskKeys): void {
  const latest = useRef(keys);
  useLayoutEffect(() => {
    latest.current = keys;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const { frame, go, scroll, later, dismiss } = latest.current;
      const card = latest.current.card();
      if (!frame || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") {
        // The warning step consumes Escape first so the window does not send Later.
        if (e.defaultPrevented) return;
        e.preventDefault();
        if (flushSync(() => latest.current.onEscape?.())) return;
        if (frame.type === "plugin_request" && frame.phase === "failed") dismiss(frame.request_id);
        else if (waiting(frame)) later();
        return;
      }
      const target = e.target as Element;
      if (target.closest?.("input, textarea")) return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        const step = e.key === "ArrowLeft" ? -1 : 1;
        if (flushSync(() => card?.stepQuestion?.(step))) return;
        go(step);
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        // The answers stay in view, so tabbing to them never scrolls what is above them.
        e.preventDefault();
        scroll(e.key === "ArrowUp" ? -1 : 1);
      } else if (/^[1-9]$/.test(e.key) && card) {
        e.preventDefault();
        // Drawn at once, so an Enter right after sends this pick.
        flushSync(() => card.pick(Number(e.key) - 1));
      } else if (e.key === "Enter" && !e.shiftKey && card && !target.closest?.("button, a")) {
        e.preventDefault();
        flushSync(() => card.send());
      }
    };
    doc.addEventListener("keydown", onKey);
    return () => doc.removeEventListener("keydown", onKey);
  }, [doc]);
}
