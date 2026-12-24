/** Deleting what she remembers: the span asked about, the delete that runs, and how it ended. */

import { useState } from "react";
import { forget, type ForgetSpan } from "../../../../../io/activity/forget";
import type { Logger } from "../../../../../logger";
import { t } from "../../../../../ui/i18n";
import type { NoticingDeps } from "./noticing-deps";

export type { ForgetSpan };

interface ForgetState {
  step: "rest" | "asking" | "deleting" | "done" | "failed";
  span: ForgetSpan;
}

export function useForget(activity: NoticingDeps["activity"], log: Logger) {
  const [{ step, span }, setState] = useState<ForgetState>({ step: "rest", span: "hour" });
  const result =
    step === "done"
      ? t(`noticing.forgot_${span}`)
      : step === "failed"
        ? t("noticing.forget_failed")
        : "";
  return {
    step,
    span,
    /** How the last delete ended, until the next question. */
    result,
    ask: (next: ForgetSpan) => setState({ step: "asking", span: next }),
    cancel: () => setState({ step: "rest", span }),
    async remove(): Promise<void> {
      setState({ step: "deleting", span });
      try {
        await forget(span, activity, log);
        setState({ step: "done", span });
      } catch {
        setState({ step: "failed", span });
      }
    },
  };
}

export type ForgetView = ReturnType<typeof useForget>;
