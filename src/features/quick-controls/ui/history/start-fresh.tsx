/** Starts a new conversation: a button that arms a confirm, whose go button runs the reset. */

import { useState } from "react";
import { Button } from "../../../../ui/controls/button/button";
import { Row } from "../../../../ui/controls/row/row";
import { t } from "../../../../ui/i18n";

interface StartFreshProps {
  onReset(): void;
}

export function StartFresh({ onReset }: StartFreshProps) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="yui-hist__action">
      <Row label={t("session.action_label")}>
        <Button
          size="sm"
          className="yui-session__reset"
          hidden={confirming}
          onClick={() => setConfirming(true)}
        >
          {t("session.reset")}
        </Button>
      </Row>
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
        <Button size="sm" className="yui-session__cancel" onClick={() => setConfirming(false)}>
          {t("session.confirm_cancel")}
        </Button>
      </div>
    </div>
  );
}
