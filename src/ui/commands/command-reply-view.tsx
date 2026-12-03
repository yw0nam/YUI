/** The command reply card as drawn: its title, running mark and close button, and the Markdown body. */

import { useSyncExternalStore } from "react";
import { type Locale, t } from "../i18n";
import type { DrawStore } from "../react-root/draw-store";
import { RefMount } from "../ref-mount";
import { entryMarkdown } from "../threads/window/entry-markdown";

export interface CommandReplyDraw {
  /** Changes on a locale switch, so the labels and an empty body render again. */
  locale: Locale;
  title: string;
  running: boolean;
  /** The settled output; null while the command runs. */
  text: string | null;
}

interface CommandReplyViewProps {
  store: DrawStore<CommandReplyDraw>;
  onClose(): void;
}

export function CommandReplyView({ store, onClose }: CommandReplyViewProps) {
  const { locale, title, running, text } = useSyncExternalStore(store.subscribe, store.get);
  return (
    <>
      <div className="yui-cmd-reply__head">
        <span>{title}</span>
        <span className="yui-cmd-reply__running" hidden={!running}>
          {running ? t("command.running") : ""}
        </span>
        <button
          type="button"
          className="yui-cmd-reply__close"
          aria-label={t("command.close")}
          onClick={onClose}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <RefMount
        className="yui-cmd-reply__body"
        deps={[text, text === "" ? locale : null]}
        mount={(host) => {
          if (text === null) host.replaceChildren();
          else if (text === "") host.textContent = t("command.empty");
          else host.replaceChildren(...entryMarkdown(text));
          return undefined;
        }}
      />
    </>
  );
}
