/** Runs a send through the drop gate, serialized so no send overtakes one waiting on activation. */

import type { AttachedFile, AttachedThread, SkillCall } from "../../contract";
import { t } from "../i18n";

export type SubmitGateResult = { ok: true; files: AttachedFile[] } | { ok: false; message: string };

/** Activates the files a send carries; null when the composer holds none. */
export type SubmitGate = () => Promise<SubmitGateResult> | null;

/** A submit handler that also receives the files its send activated. */
export type GatedSubmitHandler = (
  text: string,
  images: string[],
  threads: AttachedThread[],
  skill: SkillCall | undefined,
  files: AttachedFile[],
) => void;

export interface SubmitGateRunner {
  set(gate: SubmitGate | null): void;
  /** Whether a gate is registered, so a bare composer keeps its four-argument submit. */
  has(): boolean;
  /** Delivers one submit through the gate; a later submit waits for every earlier one. */
  submit(run: (files: AttachedFile[]) => void, fail: (message: string) => void): void;
}

export function createSubmitGateRunner(): SubmitGateRunner {
  let gate: SubmitGate | null = null;
  let tail: Promise<void> = Promise.resolve();
  let pending = 0;

  const settle = (result: Promise<SubmitGateResult>): Promise<SubmitGateResult> =>
    result.catch(() => ({ ok: false as const, message: t("local_access.activate_failed") }));

  const apply = (
    result: SubmitGateResult,
    run: (files: AttachedFile[]) => void,
    fail: (message: string) => void,
  ): void => {
    if (result.ok) run(result.files);
    else fail(result.message);
  };

  return {
    set(next) {
      gate = next;
    },
    has: () => gate !== null,
    submit(run, fail) {
      if (!gate) {
        run([]);
        return;
      }
      // A send already waiting on activation takes this one behind it, so the later send cannot land first.
      if (pending > 0) {
        pending += 1;
        tail = tail
          .then(async () => {
            const next = gate?.() ?? null;
            if (next === null) run([]);
            else apply(await settle(next), run, fail);
          })
          .finally(() => {
            pending -= 1;
          })
          .catch(() => {});
        return;
      }
      const next = gate();
      if (next === null) {
        run([]);
        return;
      }
      pending += 1;
      tail = settle(next)
        .then((result) => apply(result, run, fail))
        .finally(() => {
          pending -= 1;
        })
        .catch(() => {});
    },
  };
}
