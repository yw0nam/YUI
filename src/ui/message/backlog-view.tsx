/** The backlog panel's children as drawn: the title and the current session's earlier lines. */

import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { type Locale, t } from "../i18n";
import { renderMarkdownInline } from "../markdown/markdown";
import type { DrawStore } from "../react-root/draw-store";
import type { BacklogLine } from "./backlog";

export interface BacklogDraw {
  /** Whether the panel shows; a close keeps the rows and only hides the panel. */
  open: boolean;
  /** The session's lines at the last open, oldest first. */
  lines: readonly BacklogLine[];
  /** Changes on a locale switch, so the labels render again. */
  locale: Locale;
}

interface BacklogViewProps {
  store: DrawStore<BacklogDraw>;
}

export function BacklogView({ store }: BacklogViewProps) {
  const { lines } = useSyncExternalStore(store.subscribe, store.get);
  return (
    <>
      <div className="yui-bubble__backlog-title">{t("bubble.backlog")}</div>
      <ol className="yui-bubble__backlog-list">
        {lines.map((line, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a line is its position in the session
          <LineRow key={i} line={line} />
        ))}
      </ol>
    </>
  );
}

interface LineRowProps {
  line: BacklogLine;
}

function LineRow({ line }: LineRowProps) {
  const host = useRef<HTMLLIElement>(null);
  // Mounts the sanitized markdown after the speaker; React never renders inside it.
  useLayoutEffect(() => {
    const text = renderMarkdownInline(line.text);
    text.className = "yui-bubble__backlog-text";
    host.current?.append(text);
    return () => text.remove();
  }, [line.text]);
  return (
    <li ref={host}>
      <span className="yui-bubble__backlog-who">{line.who}</span>
    </li>
  );
}
