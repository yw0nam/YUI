/** Remembering on or off, with pause and resume, and what a missing Screen Recording permission leaves. */

import type { NoticingSettings } from "../../../../../settings/noticing/noticing-settings";
import { t } from "../../../../../ui/i18n";
import { WARN_GLYPH } from "../../glyphs";
import { SwitchRow } from "../../switches/switch-row";
import type { NoticingDeps } from "./noticing-section";

interface RememberRowProps {
  settings: NoticingDeps["settings"];
  state: Pick<NoticingSettings, "enabled" | "paused">;
  /** The picked provider accepted its key. */
  accepted: boolean;
  titlesReadable: boolean;
  openScreenSettings?: () => void;
}

export function RememberRow({
  settings,
  state: { enabled, paused },
  accepted,
  titlesReadable,
  openScreenSettings,
}: RememberRowProps) {
  const usable = enabled || accepted;
  const apps = titlesReadable ? "" : "_apps";
  const sub = !usable
    ? "noticing.off_sub"
    : !enabled
      ? `noticing.ready${apps}_sub`
      : paused
        ? "noticing.paused_sub"
        : `noticing.on${apps}_sub`;
  return (
    <SwitchRow
      className="yui-noticing-switch"
      label={t("noticing.label")}
      ariaLabel={t("noticing.label")}
      sub={
        <>
          {t(sub)}{" "}
          {enabled ? (
            <button
              type="button"
              className="yui-link-btn yui-page-link"
              onClick={() => settings.setPaused(!paused)}
            >
              {t(paused ? "noticing.resume" : "noticing.pause")}
            </button>
          ) : null}
        </>
      }
      below={
        usable && !titlesReadable ? (
          <div className="yui-noticing__notice" role="status">
            {WARN_GLYPH}
            <div>
              {t("noticing.titles_blocked")}{" "}
              {openScreenSettings ? (
                <button
                  type="button"
                  className="yui-link-btn yui-page-link"
                  onClick={openScreenSettings}
                >
                  {t("capture.action_screen_settings")}
                </button>
              ) : null}
            </div>
          </div>
        ) : null
      }
      checked={enabled}
      disabled={!usable}
      onCheckedChange={(next) => {
        settings.setEnabled(next);
        settings.setPaused(false);
      }}
    />
  );
}
