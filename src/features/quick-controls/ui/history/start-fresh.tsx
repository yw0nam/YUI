/** Starts a new conversation: a button that arms a confirm, whose go button runs the reset. */

import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "../../../../ui/controls/button/button";
import { ConfirmRow } from "../../../../ui/controls/confirm-row/confirm-row";
import { Row } from "../../../../ui/controls/row/row";
import { t } from "../../../../ui/i18n";

interface StartFreshProps {
  onReset(): void;
}

export function StartFresh({ onReset }: StartFreshProps) {
  const [confirming, setConfirming] = useState(false);
  const wasConfirming = useRef(false);
  const resetBtn = useRef<HTMLButtonElement>(null);

  // The confirm takes the focus while it is open, and hands it back to the button when it closes.
  useLayoutEffect(() => {
    if (!confirming && wasConfirming.current) resetBtn.current?.focus({ preventScroll: true });
    wasConfirming.current = confirming;
  }, [confirming]);

  return (
    <div className="yui-hist__action">
      <Row label={t("session.action_label")}>
        <Button
          ref={resetBtn}
          size="sm"
          className="yui-session__reset"
          hidden={confirming}
          onClick={() => setConfirming(true)}
        >
          {t("session.reset")}
        </Button>
      </Row>
      <ConfirmRow
        hidden={!confirming}
        question={t("session.confirm_q")}
        cancelLabel={t("session.confirm_cancel")}
        confirmLabel={t("session.confirm_go")}
        cancelClassName="yui-session__cancel"
        confirmClassName="yui-session__confirm"
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          onReset();
          setConfirming(false);
        }}
      />
    </div>
  );
}
