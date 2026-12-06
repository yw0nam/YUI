/** Row 2 of an agent's path: Copy prompt, which copies the setup prompt, and Read the steps, the skill's page. */

import { useState } from "react";
import type { AgentPreset } from "../../../../../settings/backend/chat-provider-presets";
import { useCopyText } from "../../../../../ui/copy-text/copy-text";
import { t } from "../../../../../ui/i18n";
import { DONE_GLYPH } from "../../glyphs";
import { KeyLink } from "../../sections/key-entry/key-link";
import { skillPageUrl } from "./setup-prompt";
import "./agent.css";

export function PromptRow({
  agent,
  makePrompt,
}: {
  agent: AgentPreset;
  /** The prompt to copy, made on each press. */
  makePrompt: () => string;
}) {
  const [copied, setCopied] = useState(false);
  const copy = useCopyText();

  return (
    <div className="yui-row yui-start__agent-row yui-start__rise">
      <div className="yui-row__main">
        <span className="yui-row__label">{t("start.agent_title")}</span>
        <span className="yui-row__sub">{t(copied ? "start.agent_next" : "start.agent_note")}</span>
      </div>
      <span className="yui-start__agent-actions">
        <button
          className={copied ? "yui-pill is-copied" : "yui-pill"}
          type="button"
          onClick={async () => {
            const ok = await copy.copy(makePrompt());
            setCopied(ok);
          }}
        >
          {copied ? DONE_GLYPH : null}
          {t(copied ? "start.prompt_copied" : "start.copy_prompt")}
        </button>
        <KeyLink
          url={skillPageUrl(agent, __APP_VERSION__)}
          labelKey="start.read_steps"
          className="yui-start__key-link"
        />
      </span>
      {copy.shown === null ? null : <p className="yui-start__copy-text">{copy.shown}</p>}
    </div>
  );
}
