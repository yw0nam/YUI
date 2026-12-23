/** The History page's start-fresh row: a link that arms a confirm, whose go button runs the reset. */

import { useState } from "react";
import { Button } from "../../../../ui/controls/button/button";
import { t } from "../../../../ui/i18n";

export function StartFresh({ onReset }: { onReset(): void }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="yui-group yui-hist__action">
      <div className="yui-row">
        <div className="yui-row__main">
          <span className="yui-session__action-label">{t("session.action_label")}</span>
          <span className="yui-session__action-sub">{t("session.action_sub")}</span>
        </div>
        <Button
          variant="link"
          className="yui-session__reset"
          hidden={confirming}
          onClick={() => setConfirming(true)}
        >
          {t("session.reset")}
        </Button>
      </div>
      <div className="yui-confirm" hidden={!confirming}>
        <span className="yui-confirm__q">{t("session.confirm_q")}</span>
        <Button
          variant="danger"
          size="sm"
          className="yui-session__confirm"
          onClick={() => {
            onReset();
            setConfirming(false);
          }}
        >
          {t("session.confirm_go")}
        </Button>
        <Button
          variant="soft"
          size="sm"
          className="yui-session__cancel"
          onClick={() => setConfirming(false)}
        >
          {t("session.confirm_cancel")}
        </Button>
      </div>
    </div>
  );
}
