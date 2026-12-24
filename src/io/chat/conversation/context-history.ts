/** Capped ring of recent client-context entries. */
import type { ClientContext } from "../../../contract";
import {
  createPersistedStore,
  localStorageStore,
  type PersistedStorage,
} from "../../../settings/persisted-store";

export const CONTEXT_HISTORY_CAP = 20;

export interface ContextHistoryEntry {
  ts: number;
  event_name: string;
  trigger_kind: ClientContext["trigger"]["kind"];
  client_context: ClientContext;
}

export type ContextHistoryStorage = PersistedStorage<ContextHistoryEntry[]>;

function clone(entries: ContextHistoryEntry[]): ContextHistoryEntry[] {
  return structuredClone(entries);
}

function isEntry(value: unknown): value is ContextHistoryEntry {
  if (value === null || typeof value !== "object") return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.ts === "number" &&
    typeof entry.event_name === "string" &&
    typeof entry.trigger_kind === "string" &&
    entry.client_context !== null &&
    typeof entry.client_context === "object"
  );
}

function stripNoticed(noticed: unknown): unknown {
  if (noticed === null || typeof noticed !== "object") return noticed;
  const { window: _window, earlier: _earlier, ...kept } = noticed as Record<string, unknown>;
  return kept;
}

function stripLanding(landing: unknown): unknown {
  if (landing === null || typeof landing !== "object") return landing;
  const { window_title: _title, ...kept } = landing as Record<string, unknown>;
  return kept;
}

function stripTrigger(trigger: unknown): unknown {
  if (trigger === null || typeof trigger !== "object") return trigger;
  const raw = trigger as Record<string, unknown>;
  const next: Record<string, unknown> = { ...raw };
  if ("landing" in next) next.landing = stripLanding(next.landing);
  if ("noticed" in next) next.noticed = stripNoticed(next.noticed);
  if (Array.isArray(next.waited)) {
    next.waited = next.waited.map((item) => {
      if (item === null || typeof item !== "object") return item;
      const entry = item as Record<string, unknown>;
      const kept: Record<string, unknown> = { ...entry };
      if ("landing" in kept) kept.landing = stripLanding(kept.landing);
      if ("noticed" in kept) kept.noticed = stripNoticed(kept.noticed);
      return kept;
    });
  }
  return next;
}

/** The context without window titles and noticed windows, for the plain-text records. */
export function redactClientContext(ctx: ClientContext): ClientContext {
  const out: ClientContext = { ...ctx };
  if (ctx.env) {
    const env = { ...ctx.env };
    if (env.frontmost) {
      const { window_title: _title, ...frontmost } = env.frontmost;
      env.frontmost = frontmost;
    }
    out.env = env;
  }
  if (ctx.body_state) {
    const body = { ...ctx.body_state };
    if (body.posture?.perched_on) {
      const { window_title: _title, ...perched } = body.posture.perched_on;
      body.posture = { ...body.posture, perched_on: perched };
    }
    out.body_state = body;
  }
  if (ctx.screenshot) {
    const {
      window_title: _title,
      tab_title: _tab,
      url: _url,
      ...source
    } = ctx.screenshot.source as unknown as Record<string, unknown>;
    out.screenshot = {
      ...ctx.screenshot,
      source: source as unknown as NonNullable<ClientContext["screenshot"]>["source"],
    };
  }
  if (ctx.trigger) out.trigger = stripTrigger(ctx.trigger) as ClientContext["trigger"];
  return out;
}

function parse(value: unknown): ContextHistoryEntry[] | null {
  if (!Array.isArray(value) || !value.every(isEntry)) return null;
  return clone(value.slice(-CONTEXT_HISTORY_CAP));
}

export function createContextHistory(opts?: { storage?: ContextHistoryStorage }) {
  const core = createPersistedStore<ContextHistoryEntry[]>({
    storage: opts?.storage,
    defaults: [],
    parse,
    equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    clone,
  });

  return {
    get: core.get,

    append(entry: ContextHistoryEntry): void {
      const kept: ContextHistoryEntry = {
        ...entry,
        client_context: redactClientContext(entry.client_context),
      };
      core.commit([...core.current(), clone([kept])[0]!].slice(-CONTEXT_HISTORY_CAP));
    },

    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export function localStorageContextHistory(key = "yui.context-history"): ContextHistoryStorage {
  return localStorageStore<ContextHistoryEntry[]>(key);
}
