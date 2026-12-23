/** Delete the last hour: an inline confirm that starts on Cancel, then what was really deleted. */

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { ActivityClient } from "../../../../../io/activity/activity-client";
import { Row } from "../../../../../ui/controls/row/row";
import { t } from "../../../../../ui/i18n";
import { WARN_GLYPH } from "../../glyphs";
import "../../../../../ui/controls/check-line/check-line.css";

const HOUR_MS = 3_600_000;

type DeleteState = "idle" | "asking" | "deleting" | "done" | "failed";

export function DeleteHourGroup({ activity }: { activity: Pick<ActivityClient, "deleteSince"> }) {
  const [state, setState] = useState<DeleteState>("idle");
  const start = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);

  function close(next: DeleteState): void {
    flushSync(() => setState(next));
    start.current?.focus();
  }

  async function remove(): Promise<void> {
    setState("deleting");
    try {
      await activity.deleteSince(Date.now() - HOUR_MS);
      close("done");
    } catch {
      close("failed");
    }
  }

  if (state === "asking" || state === "deleting") {
    return (
      <div className="yui-group">
        <div className="yui-confirm yui-noticing__confirm">
          <p className="yui-noticing__confirm-text">
            <span className="yui-row__label">{t("noticing.delete_question")}</span>
            <span className="yui-row__sub">{t("noticing.delete_sent")}</span>
          </p>
          <button
            type="button"
            className="yui-pill yui-pill--go"
            disabled={state === "deleting"}
            onClick={() => void remove()}
          >
            {t("noticing.delete_go")}
          </button>
          <button
            ref={cancel}
            type="button"
            className="yui-pill"
            disabled={state === "deleting"}
            onClick={() => close("idle")}
          >
            {t("cue.confirm_cancel")}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="yui-group">
      <Row
        label={t("noticing.delete_label")}
        sub={
          <span role="status">
            {t(state === "done" ? "noticing.delete_done" : "noticing.delete_sub")}
          </span>
        }
      >
        <button
          ref={start}
          type="button"
          className="yui-pill"
          aria-label={t("noticing.delete_label")}
          onClick={() => {
            flushSync(() => setState("asking"));
            cancel.current?.focus();
          }}
        >
          {t("noticing.delete_go")}
        </button>
        {state === "failed" ? (
          <div className="yui-check__err yui-check__fade" role="alert">
            {WARN_GLYPH}
            <div>{t("noticing.delete_failed")}</div>
          </div>
        ) : null}
      </Row>
    </div>
  );
}
