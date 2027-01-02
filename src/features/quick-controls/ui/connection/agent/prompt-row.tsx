/** Step 1 of an agent's path: Copy prompt, which copies the setup prompt, and Read the steps, the skill's page. */

import { useState } from "react";
import type { AgentPreset } from "../../../../../settings/backend/chat-provider-presets";
import { Button } from "../../../../../ui/controls/button/button";
import { Row } from "../../../../../ui/controls/row/row";
import { useCopyText } from "../../../../../ui/copy-text/use-copy-text";
import { t } from "../../../../../ui/i18n";
import { DONE_GLYPH } from "../../glyphs";
import { KeyLink } from "../../sections/key-entry/key-link";
import { skillPageUrl } from "./setup-prompt";
import "./agent.css";

interface PromptRowProps {
  agent: AgentPreset;
  /** The prompt to copy, made on each press. */
  makePrompt: () => string;
}

export function PromptRow({ agent, makePrompt }: PromptRowProps) {
  const [copied, setCopied] = useState(false);
  const copy = useCopyText();

  return (
    <Row
      className="yui-agent__row yui-agent__rise"
      label={t("start.agent_title", { name: agent.name })}
      sub={copied ? t("start.agent_next") : undefined}
    >
      <span className="yui-agent__actions">
        <Button
          variant="soft"
          size="sm"
          className={copied ? "is-copied" : undefined}
          onClick={async () => {
            const ok = await copy.copy(makePrompt());
            setCopied(ok);
          }}
        >
          {copied ? DONE_GLYPH : null}
          {t(copied ? "start.prompt_copied" : "start.copy_prompt")}
        </Button>
        <KeyLink url={skillPageUrl(agent, __APP_VERSION__)} labelKey="start.read_steps" />
      </span>
      {copy.shown === null ? null : <p className="yui-agent__copy-text">{copy.shown}</p>}
    </Row>
  );
}
