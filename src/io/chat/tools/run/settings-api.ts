/** yui.settings: the exposed settings document, and a patch whose allow paths wait for the user. */

import type { PatchRow, SettingsChange } from "../../../../settings/agent-access/document";
import { applyPatch, readDocument, writeRow } from "../../../../settings/agent-access/document";
import { ROWS } from "../../../../settings/agent-access/rows";
import type { SettingsStores } from "../../../../settings/settings-stores";

/** The user's decision on a write's allow paths: the paths allowed and their note, or no answer. */
export type SettingsDecision = { allow: readonly string[]; note?: string } | "no answer";

/** Asks the user once for every allow path of a write; the signal withdraws the ask. */
export type RequestSettings = (
  request: { changes: SettingsChange[]; why?: string },
  signal: AbortSignal,
) => Promise<SettingsDecision>;

export type WriteResults = Record<
  string,
  "ok" | "denied" | "no answer" | `ok: ${string}` | `denied: ${string}` | `error: ${string}`
>;

export interface SettingsApi {
  read(): Record<string, unknown>;
  write(patch: object, why: string | undefined, signal: AbortSignal): Promise<WriteResults>;
}

export function createSettingsApi(deps: {
  stores: SettingsStores;
  request: RequestSettings;
  /** Rows the io layer owns, alongside the settings-table rows. */
  rows?: readonly PatchRow[];
  /** Wraps store writes (never the Ask wait) so agent mutations stay distinct from user edits. */
  runWrite?: <T>(fn: () => Promise<T> | T) => Promise<T>;
}): SettingsApi {
  const rows: readonly PatchRow[] = deps.rows?.length ? [...ROWS, ...deps.rows] : ROWS;
  const runWrite = deps.runWrite ?? (async <T>(fn: () => Promise<T> | T) => fn());
  return {
    read: () => readDocument(deps.stores, rows),
    write: async (patch, why, signal) => {
      const { direct, allow } = await runWrite(() => applyPatch(deps.stores, patch, rows));
      const results: WriteResults = { ...direct };
      if (allow.length === 0) return results;
      const decision = await deps.request({ changes: allow, why }, signal);
      for (const change of allow) {
        if (typeof decision === "string") {
          results[change.path] = decision;
          continue;
        }
        const { note } = decision;
        if (!decision.allow.includes(change.path)) {
          results[change.path] = note ? `denied: ${note}` : "denied";
          continue;
        }
        const row = rows.find((entry) => entry.path === change.path);
        if (!row) {
          results[change.path] = `error: invalid ${change.path}`;
          continue;
        }
        const valid = row.valid(deps.stores, change.to);
        if (valid !== true) {
          results[change.path] =
            `error: ${typeof valid === "string" ? valid : `invalid ${change.path}`}`;
          continue;
        }
        const written = await runWrite(() => writeRow(row, deps.stores, change.to));
        results[change.path] = written === "ok" && note ? `ok: ${note}` : written;
      }
      return results;
    },
  };
}
