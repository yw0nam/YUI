/** Row 2 of an agent's path: Copy prompt, which copies the setup prompt, and Read the steps, the skill's page. */

import { useState } from "react";
import { t } from "../../../i18n";
import type { AgentPreset } from "../../constants";
import { DONE_GLYPH } from "../../glyphs";
import { KeyLink } from "../quick-start/key-link";
import { copyText } from "./copy-text";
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
  // The prompt as text, where the clipboard refused it.
  const [shown, setShown] = useState<string | null>(null);

  async function copy(): Promise<void> {
    const prompt = makePrompt();
    const ok = await copyText(prompt);
    setCopied(ok);
    setShown(ok ? null : prompt);
  }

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
          onClick={() => void copy()}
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
      {shown === null ? null : <p className="yui-start__copy-text">{shown}</p>}
    </div>
  );
}
