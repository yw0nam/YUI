/** Under an agent's prompt row while another server is set: connecting the agent replaces it. */

import { t } from "../../../../../ui/i18n";

export function ReplacesLine({ name }: { name: string }) {
  return (
    <div className="yui-row yui-agent__rise">
      <p className="yui-agent__own">{t("start.agent_replaces", { name })}</p>
    </div>
  );
}
