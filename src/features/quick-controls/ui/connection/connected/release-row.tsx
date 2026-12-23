/** The Connection page's release row: the two releases a connected WebSocket backend and this app run, and the way to set the backend's side. */

import { useState } from "react";
import type { releaseGap } from "../../../../../io/chat/websocket/release-gap";
import { AGENT_PRESETS } from "../../../../../settings/backend/chat-provider-presets";
import { Button } from "../../../../../ui/controls/button/button";
import { Row } from "../../../../../ui/controls/row/row";
import { useCopyText } from "../../../../../ui/copy-text/copy-text";
import { t } from "../../../../../ui/i18n";
import { DONE_GLYPH } from "../../glyphs";
import { setupPrompt } from "../agent/setup-prompt";
import type { ChatReading } from "../setup/chat-reading";
import "../agent/agent.css";

export function ReleaseRow({
  chat,
  theirs,
  gap,
}: {
  chat: ChatReading;
  /** The release the backend's `ready` named. */
  theirs: string;
  gap: NonNullable<ReturnType<typeof releaseGap>>;
}) {
  const mine = __APP_VERSION__;
  const [copied, setCopied] = useState(false);
  const copy = useCopyText();
  const agent = AGENT_PRESETS.find((p) => p.id === chat.preset?.id);
  if (!agent) {
    return (
      <Row
        label={t("release.line_host", { theirs, mine })}
        sub={t("release.next_host", { mine })}
      />
    );
  }
  const next = copied
    ? t("start.agent_next")
    : t(gap === "newer" ? "release.next_newer" : "release.next", { theirs, mine });
  return (
    <Row
      className="yui-agent__row"
      label={t("release.line", { name: agent.name, theirs, mine })}
      sub={next}
    >
      <span className="yui-agent__actions">
        <Button
          variant="soft"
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
  );
}
