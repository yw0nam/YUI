/**
 * One server line: checks on run, shows the answer, checks again when the watched fields or the
 * service's key change, and drops whatever a newer run superseded.
 */

import { type Ref, useEffect, useImperativeHandle, useState } from "react";
import type { ServerCheck } from "../../../../../io/http/server-check";
import { StatusLine } from "../status-line/status-line";
import type { StatusView } from "../status-line/status-view";
import { serverLineView } from "./server-line-view";

/** The check's own state, where the view's class strings cannot say it. */
export type ServerAnswerState = "checking" | "ok" | "failed" | null;

/** What the line shows, null while it hides, and what its button does. */
export interface ServerAnswer {
  view: StatusView | null;
  act: () => void;
  state: ServerAnswerState;
}

export const NO_ANSWER: ServerAnswer = { view: null, act: () => {}, state: null };

/** The line's run, which the page calls when it is entered. */
export type ServerLineRun = () => void;

export interface ServerLineProps {
  /** Asks the server; null says there is nothing to check — the line hides. */
  check: () => Promise<ServerCheck | null>;
  /** The host the line names; "" hides the line and skips the check. */
  host: () => string;
  /** The fields whose change re-checks, as one comparable string. */
  watch: () => string;
  /** The endpoints store — re-checks only when watch() changed. */
  subscribe: (cb: () => void) => () => void;
  /** The service's key store — re-checks on every notify. */
  subscribeKey: (cb: () => void) => () => void;
  run: Ref<ServerLineRun>;
  /** The refused state's action in place of the recheck, where the line has one. */
  refusedAction?: { label: string; run: () => void };
  /** Hears each answer the line shows, with what its button does. */
  onAnswer?: (answer: ServerAnswer) => void;
}

export function ServerLine({
  check,
  host,
  watch,
  subscribe,
  subscribeKey,
  run,
  refusedAction,
  onAnswer,
}: ServerLineProps) {
  const [view, setView] = useState<StatusView | null>(null);
  const [state, setState] = useState<ServerAnswerState>(null);
  const [refused, setRefused] = useState(false);
  // The line keeps the getters and subscriptions it mounted with.
  const [line] = useState(() => {
    let seq = 0;
    let watched = "";
    async function runCheck(): Promise<void> {
      const mine = ++seq;
      watched = watch();
      const name = host();
      if (name === "") {
        setView(null);
        setState(null);
        return;
      }
      setRefused(false);
      setView(serverLineView("checking", name));
      setState("checking");
      const result = await check();
      if (mine !== seq) return;
      setRefused(result?.kind === "refused");
      setView(result === null ? null : serverLineView(result, name));
      setState(
        result === null
          ? null
          : result.kind === "ok" || result.kind === "malformed"
            ? "ok"
            : "failed",
      );
    }
    return {
      run: runCheck,
      bind(): () => void {
        const off = subscribe(() => {
          if (watch() !== watched) void runCheck();
        });
        const offKey = subscribeKey(() => {
          void runCheck();
        });
        return () => {
          off();
          offKey();
          // A check still in flight lands nowhere.
          seq += 1;
        };
      },
    };
  });

  useImperativeHandle(run, () => () => void line.run(), [line]);

  useEffect(() => line.bind(), [line]);

  const swapped = refused && refusedAction && view;
  const shown = swapped ? { ...view, action: refusedAction.label } : view;
  const act = (): void => (swapped ? refusedAction.run() : void line.run());

  // biome-ignore lint/correctness/useExhaustiveDependencies: one report per answer, not per render.
  useEffect(() => {
    onAnswer?.({ view: shown, act, state });
    return () => onAnswer?.(NO_ANSWER);
  }, [view, refused, state]);

  return <StatusLine view={shown} onAction={act} />;
}
