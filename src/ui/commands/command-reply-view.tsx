/** The command reply card as drawn: its title, running mark and close button, and the Markdown body. */

import { useSyncExternalStore } from "react";
import { Button } from "../controls/button/button";
import { Glyph } from "../glyph/glyph";
import { BOLD_ICON_ATTRS, CROSS_PATHS } from "../glyph/glyph-markup";
import { type Locale, t } from "../i18n";
import { entryMarkdown } from "../markdown/entry-markdown";
import type { DrawStore } from "../react-root/draw-store";
import { RefMount } from "../ref-mount";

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
        <Button
          className="yui-cmd-reply__close"
          variant="quiet"
          size="sm"
          iconOnly
          aria-label={t("command.close")}
          onClick={onClose}
        >
          <Glyph attrs={BOLD_ICON_ATTRS} paths={CROSS_PATHS} />
        </Button>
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
