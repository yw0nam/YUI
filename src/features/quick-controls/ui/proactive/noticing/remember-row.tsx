/** Remembering on or off, with pause and resume in place, and what keeps once it is off or paused. */

import type { NoticingSettings } from "../../../../../settings/noticing/noticing-settings";
import { Button } from "../../../../../ui/controls/button/button";
import { t } from "../../../../../ui/i18n";
import { SwitchRow } from "../../switches/switch-row";
import type { NoticingDeps } from "./noticing-deps";

interface RememberRowProps {
  settings: NoticingDeps["settings"];
  state: Pick<NoticingSettings, "enabled" | "paused">;
  /** The picked company accepted its key. */
  accepted: boolean;
  /** Something may be left to delete. */
  keeps: boolean;
  onDelete(): void;
}

export function RememberRow({
  settings,
  state: { enabled, paused },
  accepted,
  keeps,
  onDelete,
}: RememberRowProps) {
  const sub = paused ? "noticing.paused_sub" : "noticing.on_sub";
  return (
    <SwitchRow
      className="yui-noticing-switch"
      label={t("noticing.label")}
      ariaLabel={t("noticing.label")}
      sub={
        enabled ? (
          <>
            {t(sub)}{" "}
            <Button variant="link" onClick={() => settings.setPaused(!paused)}>
              {t(paused ? "noticing.resume" : "noticing.pause")}
            </Button>
          </>
        ) : accepted ? null : (
          t("noticing.off_sub")
        )
      }
      below={
        keeps && (!enabled || paused) ? (
          <p className="yui-noticing__keeps">
            {t("noticing.keeps")}{" "}
            <Button variant="link" onClick={onDelete}>
              {t("noticing.keeps_go")}
            </Button>
          </p>
        ) : null
      }
      checked={enabled}
      disabled={!enabled && !accepted}
      onCheckedChange={(next) => {
        settings.setEnabled(next);
        settings.setPaused(false);
      }}
    />
  );
}
