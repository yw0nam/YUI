import { describe, expect, it, vi } from "vitest";
import {
  CONTEXT_HISTORY_CAP,
  type ContextHistoryEntry,
  type ContextHistoryStorage,
  createContextHistory,
} from "./context-history";

function entry(ts: number): ContextHistoryEntry {
  return {
    ts,
    event_name: "user.text",
    trigger_kind: "user",
    client_context: {
      env: { timestamp: new Date(ts).toISOString(), timezone: "UTC" },
      trigger: { kind: "user" },
    },
  };
}

describe("context history", () => {
  it("keeps only the newest 20 entries", () => {
    const store = createContextHistory();
    for (let index = 0; index < CONTEXT_HISTORY_CAP + 3; index++) store.append(entry(index));

    expect(store.get()).toHaveLength(CONTEXT_HISTORY_CAP);
    expect(store.get()[0]?.ts).toBe(3);
  });

  it("persists appends and reloads cross-window storage", () => {
    let value: ContextHistoryEntry[] | null = null;
    const storage: ContextHistoryStorage = {
      load: () => value,
      save: vi.fn((next) => {
        value = next;
      }),
    };
    const store = createContextHistory({ storage });
    store.append(entry(1));
    expect(storage.save).toHaveBeenCalledOnce();

    value = [entry(2)];
    store.reloadFromStorage();
    expect(store.get()[0]?.ts).toBe(2);
  });

  it("drops frontmost titles and noticed windows when it loads stored entries", () => {
    const value: ContextHistoryEntry[] | null = [
      {
        ts: 1,
        event_name: "proactive.noticed",
        trigger_kind: "noticed",
        client_context: {
          env: {
            timestamp: "2026-12-23T10:00:00+09:00",
            timezone: "Asia/Seoul",
            frontmost: { app: "Safari", window_title: "Error 500", since: 10 },
          },
          body_state: {
            posture: {
              state: "sitting",
              perched_on: { app: "Cursor", window_title: "contract.md", edge: "top" },
            },
            since: 1,
            for_min: 2,
            place: "desktop",
            holding: null,
            mouth: null,
            away: null,
          },
          screenshot: {
            enabled: true,
            source: { kind: "window", app: "Cursor", window_title: "contract.md" },
          },
          trigger: {
            kind: "noticed",
            landing: { surface: "window", app: "Cursor", window_title: "contract.md" },
            noticed: {
              reason: "stuck",
              label: "Stuck",
              applies: "The same error comes back.",
              moment: "settle",
              window: { app: "Safari", title: "Error 500" },
              earlier: { app: "Safari", title: "Error 500", day: "2026-12-20" },
            },
            waited: [
              {
                kind: "noticed",
                at: 9,
                landing: { surface: "window", app: "Cursor", window_title: "contract.md" },
                noticed: {
                  reason: "stuck",
                  label: "Stuck",
                  applies: "The same error comes back.",
                  moment: "news",
                  window: { app: "Safari", title: "Error 500" },
                },
              },
            ],
          },
        },
      },
    ];
    const storage: ContextHistoryStorage = { load: () => value, save: vi.fn() };
    const store = createContextHistory({ storage });

    expect(store.get()).toEqual([
      {
        ts: 1,
        event_name: "proactive.noticed",
        trigger_kind: "noticed",
        client_context: {
          env: {
            timestamp: "2026-12-23T10:00:00+09:00",
            timezone: "Asia/Seoul",
            frontmost: { app: "Safari", since: 10 },
          },
          body_state: {
            posture: {
              state: "sitting",
              perched_on: { app: "Cursor", edge: "top" },
            },
            since: 1,
            for_min: 2,
            place: "desktop",
            holding: null,
            mouth: null,
            away: null,
          },
          screenshot: {
            enabled: true,
            source: { kind: "window", app: "Cursor" },
          },
          trigger: {
            kind: "noticed",
            landing: { surface: "window", app: "Cursor" },
            noticed: {
              reason: "stuck",
              label: "Stuck",
              applies: "The same error comes back.",
              moment: "settle",
            },
            waited: [
              {
                kind: "noticed",
                at: 9,
                landing: { surface: "window", app: "Cursor" },
                noticed: {
                  reason: "stuck",
                  label: "Stuck",
                  applies: "The same error comes back.",
                  moment: "news",
                },
              },
            ],
          },
        },
      },
    ]);
  });

  it("drops the title and address of a captured browser tab when it loads", () => {
    const stored = entry(1);
    stored.client_context.screenshot = {
      enabled: true,
      source: {
        kind: "browser_tab",
        browser: "Chrome",
        tab_title: "My bank",
        url: "https://bank.example/account",
      },
    };
    const store = createContextHistory({ storage: { load: () => [stored], save: () => {} } });

    expect(store.get()[0]?.client_context.screenshot?.source).toEqual({
      kind: "browser_tab",
      browser: "Chrome",
    });
  });
});
