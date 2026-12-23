/** The Start at login row in Settings › General. */

import type { ReactNode } from "react";
import type { Os } from "../../../tauri-env";
import { Button } from "../../../ui/controls/button/button";
import { Row } from "../../../ui/controls/row/row";
import { Switch } from "../../../ui/controls/switch";
import { Glyph } from "../../../ui/glyph/glyph";
import { BOLD_ICON_ATTRS, WARN_PATHS } from "../../../ui/glyph/glyph-markup";
import { t } from "../../../ui/i18n";
import type { LoginItem } from "../io/login-item";
import { useLoginItem } from "./use-login-item";
import "../../../ui/controls/check-line/check-line.css";
import "./start-at-login-row.css";

interface StartAtLoginRowDeps {
  loginItem: LoginItem;
  os: Os;
}

function StartAtLoginRow({ loginItem, os }: StartAtLoginRowDeps): ReactNode {
  const { view, pending, set } = useLoginItem(loginItem);
  if (view === null || view === "unavailable") return null;

  const system = os === "windows" ? "win" : "mac";
  const label = t(`start_at_login.label_${system}`);
  const openSettings = (
    <Button variant="link" onClick={loginItem.openSettings}>
      {t(`start_at_login.open_${system}`)}
    </Button>
  );
  const detail =
    view === "blocked" ? (
      <span className="yui-row__sub yui-start-at-login__state">
        {t(`start_at_login.blocked_${system}`)} {openSettings}
      </span>
    ) : view === "unsupported" ? (
      <span className="yui-row__sub yui-start-at-login__state">
        {t("start_at_login.unsupported")}
      </span>
    ) : null;

  return (
    <Row label={label} sub={t(`start_at_login.sub_${system}`)} detail={detail}>
      <Switch
        checked={view === "on" || view === "refused_off"}
        disabled={pending || view === "unsupported"}
        label={label}
        onCheckedChange={(on) => void set(on)}
      />
      {view === "refused_on" || view === "refused_off" ? (
        <div className="yui-check__err yui-check__fade" role="alert">
          <Glyph attrs={BOLD_ICON_ATTRS} paths={WARN_PATHS} />
          <div>
            <span className="yui-check__err-text">{t(`start_at_login.${view}_${system}`)}</span>{" "}
            <span className="yui-check__err-help">{t("start_at_login.refused_help")}</span>
            {openSettings}
          </div>
        </div>
      ) : null}
    </Row>
  );
}

/** The row as the General page draws it. */
export function createStartAtLoginRow(deps: StartAtLoginRowDeps): () => ReactNode {
  return () => <StartAtLoginRow {...deps} />;
}
