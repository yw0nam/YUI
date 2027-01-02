/** The two sides run different releases: a row that opens on both numbers, the next step and the prompt that sets the backend's side. */

import { useState } from "react";
import type { releaseGap } from "../../../../../io/chat/websocket/release-gap";
import { AGENT_PRESETS } from "../../../../../settings/backend/chat-provider-presets";
import { Button } from "../../../../../ui/controls/button/button";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { Row } from "../../../../../ui/controls/row/row";
import { useCopyText } from "../../../../../ui/copy-text/use-copy-text";
import { t } from "../../../../../ui/i18n";
import { DONE_GLYPH } from "../../glyphs";
import { setupPrompt } from "../agent/setup-prompt";
import type { ChatReading } from "../chat-connection";
import "../agent/agent.css";

interface ReleaseRowProps {
  chat: ChatReading;
  /** The release the backend's `ready` named. */
  theirs: string;
  gap: NonNullable<ReturnType<typeof releaseGap>>;
}

export function ReleaseRow({ chat, theirs, gap }: ReleaseRowProps) {
  const mine = __APP_VERSION__;
  const [copied, setCopied] = useState(false);
  const copy = useCopyText();
  const agent = AGENT_PRESETS.find((p) => p.id === chat.preset?.id);
  return (
    <DisclosureRow label={t("release.title")}>
      {agent ? (
        <Row
          className="yui-agent__row"
          label={t("release.line", { name: agent.name, theirs, mine })}
          sub={
            copied
              ? t("start.agent_next")
              : t(gap === "newer" ? "release.next_newer" : "release.next", { theirs, mine })
          }
        >
          <span className="yui-agent__actions">
            <Button
              size="sm"
              className={copied ? "is-copied" : undefined}
              onClick={async () =>
                setCopied(await copy.copy(setupPrompt(agent, { version: mine, url: chat.url })))
              }
            >
              {copied ? DONE_GLYPH : null}
              {t(copied ? "start.prompt_copied" : "start.copy_prompt")}
            </Button>
          </span>
          {copy.shown === null ? null : <p className="yui-agent__copy-text">{copy.shown}</p>}
        </Row>
      ) : (
        <Row
          label={t("release.line_host", { theirs, mine })}
          sub={t("release.next_host", { mine })}
        />
      )}
    </DisclosureRow>
  );
}
