/** Deleting what she remembers: the span asked about, the delete that runs, and how it ended. */

import { useState } from "react";
import type { Logger } from "../../../../../logger";
import { t } from "../../../../../ui/i18n";
import type { NoticingDeps } from "./noticing-deps";

const HOUR_MS = 3_600_000;

export type ForgetSpan = "hour" | "all";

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
        await (span === "hour" ? activity.deleteSince(Date.now() - HOUR_MS) : activity.deleteAll());
        setState({ step: "done", span });
      } catch {
        // The error may name a file; the span alone is logged.
        log.warn("delete_incomplete", { span });
        setState({ step: "failed", span });
      }
    },
  };
}

export type ForgetView = ReturnType<typeof useForget>;
