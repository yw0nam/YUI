/** Delete memories: the last hour or everything, each after one more question, with the result as the row's value. */

import { useRef } from "react";
import { flushSync } from "react-dom";
import { Button } from "../../../../../ui/controls/button/button";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { TroubleLine } from "../../../../../ui/controls/trouble-line/trouble-line";
import { t } from "../../../../../ui/i18n";
import { ConfirmBox, ignoreRepeatedClick } from "../../sections/confirm-box/confirm-box";
import { openAndFocus } from "../../tabs/open-and-focus";
import type { ForgetSpan, ForgetView } from "./use-forget";

const SPANS: readonly ForgetSpan[] = ["hour", "all"];

export function ForgetRow({ forget }: { forget: ForgetView }) {
  const row = useRef<HTMLDetailsElement>(null);
  const spans = useRef<HTMLDivElement>(null);
  const { step, span } = forget;
  const confirming = step === "asking" || step === "deleting";

  function cancel(): void {
    flushSync(forget.cancel);
    spans.current?.querySelectorAll("button")[SPANS.indexOf(span)]?.focus();
  }

  async function remove(): Promise<void> {
    await forget.remove();
    // The answers were locked while it ran, which drops the keyboard's place.
    if (document.activeElement === document.body) row.current?.querySelector("summary")?.focus();
  }

  return (
    <>
      <DisclosureRow
        ref={row}
        className="yui-noticing-forget"
        label={t("noticing.forget")}
        value={step === "done" ? forget.result : undefined}
      >
        <div className="yui-noticing__forget" onClickCapture={ignoreRepeatedClick} ref={spans}>
          {confirming ? (
            <ConfirmBox
              question={t(`noticing.forget_${span}_question`)}
              note={t("noticing.forget_note")}
              action={t(step === "deleting" ? "noticing.forgetting" : "noticing.delete_go")}
              busy={step === "deleting"}
              onConfirm={() => void remove()}
              onCancel={cancel}
            />
          ) : (
            SPANS.map((id) => (
              <Button key={id} size="sm" onClick={() => forget.ask(id)}>
                {t(`noticing.forget_${id}`)}
              </Button>
            ))
          )}
        </div>
      </DisclosureRow>
      {step === "failed" ? (
        <TroubleLine
          danger
          announce={false}
          text={forget.result}
          fix={
            <Button
              variant="link"
              onClick={() => {
                flushSync(() => forget.ask(span));
                openAndFocus(spans.current?.querySelector("button"));
              }}
            >
              {t("noticing.forget_retry")}
            </Button>
          }
        />
      ) : null}
    </>
  );
}
