// @vitest-environment jsdom
// Session context readout and delegated-work list through the whole panel.

import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChatHistoryStore } from "../../../../../io/chat/conversation/chat-history-store";
import { createSessionDiagnosticsStore } from "../../../../../io/chat/conversation/session-diagnostics";
import { createSessionStore } from "../../../../../io/chat/conversation/session-store";
import type { DelegationItem } from "../../../../../io/chat/push/push-frames";
import type { PushSocketState } from "../../../../../io/chat/push/push-socket";
import { createEndpointsSettings } from "../../../../../settings/backend/endpoints-settings";
import { setLocale, t } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs } from "../../test-helpers";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const qcs: ReturnType<typeof createQuickControls>[] = [];
const track = (qc: ReturnType<typeof createQuickControls>) => {
  qcs.push(qc);
  return qc;
};
/** Disposes one panel inside act and drops it from the afterEach sweep. */
const dispose = (qc: ReturnType<typeof createQuickControls>) => {
  qcs.splice(qcs.indexOf(qc), 1);
  act(() => qc.dispose());
};

afterEach(() => {
  act(() => {
    for (const qc of qcs.splice(0)) qc.dispose();
  });
});

const NOW = 1_789_365_900_000;

function running(id: string, startedAgoMs: number): DelegationItem {
  return { id, title: `work ${id}`, started_at: NOW - startedAgoMs, state: "running" };
}

function done(id: string, endedAgoMs: number): DelegationItem {
  return {
    id,
    title: `work ${id}`,
    started_at: NOW - endedAgoMs - 600_000,
    state: "done",
    ended_at: NOW - endedAgoMs,
  };
}

/** The list as the settings window sees it — a mirrored store the bridge refills. */
function fakeDelegations(initial: DelegationItem[] = []) {
  let items = initial;
  const subs = new Set<(items: DelegationItem[]) => void>();
  return {
    get: () => items,
    subscribe(cb: (items: DelegationItem[]) => void) {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
    emit(next: DelegationItem[]): void {
      items = next;
      for (const cb of subs) cb(next);
    },
    /** Replaces the list the getter returns without notifying a subscriber. */
    setSilently(next: DelegationItem[]): void {
      items = next;
    },
    listenerCount: () => subs.size,
    refresh: vi.fn(),
  };
}

/** The socket as the settings window sees it — a mirror the pet window feeds. */
function fakePushSocket(
  initial: PushSocketState = {
    kind: "ready",
    chat_id: "yui-3f9a2c1d",
    base_url: "http://127.0.0.1:8646",
  },
) {
  let state = initial;
  const subs = new Set<(s: PushSocketState) => void>();
  return {
    getState: () => state,
    onState(cb: (s: PushSocketState) => void) {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
    sendReset: vi.fn(() => true),
    reconnectNow: vi.fn(),
    emit(next: PushSocketState): void {
      state = next;
      for (const cb of subs) cb(next);
    },
  };
}

describe("createQuickControls — session section delegated list", () => {
  let mount: HTMLElement;

  beforeEach(() => {
    let rafId = 0;
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return ++rafId;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    vi.useFakeTimers({
      now: NOW,
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
    });

    setLocale("ko");
    mount = document.createElement("div");
    document.body.appendChild(mount);
  });

  afterEach(() => {
    mount.remove();
    vi.restoreAllMocks();
    vi.useRealTimers();
    setLocale("en");
  });

  function buildQc(delegations: ReturnType<typeof fakeDelegations>) {
    // The occupancy readout and the delegated list share the session section, which renders
    // once the three stores it needs are given.
    return track(
      createQuickControls({
        ...defaultQcArgs(mount),
        transcript: createChatHistoryStore(),
        sessionStore: createSessionStore(),
        sessionDiagnostics: createSessionDiagnosticsStore(),
        delegations,
      }),
    );
  }

  function delegEl(qc: { el: HTMLElement }): HTMLElement {
    return qc.el.querySelector<HTMLElement>(".yui-session__deleg")!;
  }

  function rowTimes(qc: { el: HTMLElement }): string[] {
    return [
      ...qc.el.querySelectorAll<HTMLElement>(".yui-session__deleg-rows .yui-deleg__item-time"),
    ].map((el) => el.textContent);
  }

  it("stays hidden while the mirrored list is empty", () => {
    const qc = buildQc(fakeDelegations());
    act(() => qc.open());

    expect(delegEl(qc).hidden).toBe(true);
  });

  it("shows the list under the context stat line once items arrive", () => {
    const delegations = fakeDelegations();
    const qc = buildQc(delegations);
    act(() => qc.open());
    expect(delegEl(qc).hidden).toBe(true);

    act(() => {
      delegations.emit([done("d-2", 12 * 60_000), running("d-1", 4 * 60_000)]);
    });

    expect(delegEl(qc).hidden).toBe(false);
    expect(qc.el.querySelector<HTMLElement>(".yui-session__deleg-title")!.textContent).toBe(
      t("deleg.list_title"),
    );
    // Same rows as the chip's popover: running first, elapsed for running, done-ago for done.
    expect(rowTimes(qc)).toEqual(["4분", "끝남 · 12분 전"]);
  });

  it("hides again when the list empties", () => {
    const delegations = fakeDelegations([running("d-1", 60_000)]);
    const qc = buildQc(delegations);
    act(() => qc.open());
    expect(delegEl(qc).hidden).toBe(false);

    act(() => {
      delegations.emit([]);
    });

    expect(delegEl(qc).hidden).toBe(true);
  });

  it("opens a finished item's summary under its row in the session section", () => {
    const delegations = fakeDelegations();
    const qc = buildQc(delegations);
    act(() => qc.open());

    act(() => {
      delegations.emit([{ ...done("d-1", 60_000), status: "ok", summary: "All green." }]);
    });

    act(() => {
      qc.el.querySelector<HTMLButtonElement>(".yui-session__deleg-rows button")!.click();
    });

    expect(qc.el.querySelector(".yui-deleg__summary-text")!.textContent).toBe("All green.");
  });

  it("refreshes the times once a minute while items are held", () => {
    const delegations = fakeDelegations([running("d-1", 4 * 60_000)]);
    const qc = buildQc(delegations);
    act(() => qc.open());
    expect(rowTimes(qc)).toEqual(["4분"]);

    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    expect(rowTimes(qc)).toEqual(["5분"]);
  });

  it("asks the mirror to refresh on the minute tick, so it re-filters past its TTL", () => {
    const delegations = fakeDelegations([running("d-1", 4 * 60_000)]);
    const qc = buildQc(delegations);
    act(() => qc.open());

    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    expect(delegations.refresh).toHaveBeenCalledOnce();
  });

  it("does not arm the minute timer for a list of finished items", () => {
    const delegations = fakeDelegations();
    const qc = buildQc(delegations);
    act(() => qc.open());

    act(() => {
      delegations.emit([done("d-1", 60_000)]);
    });
    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    expect(delegations.refresh).not.toHaveBeenCalled();
  });

  // The rows come from the history; with the transport down the lost line sits above them.
  describe("lost connection", () => {
    function buildPushQc(
      delegations: ReturnType<typeof fakeDelegations>,
      pushSocket: ReturnType<typeof fakePushSocket>,
    ) {
      const endpointsSettings = createEndpointsSettings();
      endpointsSettings.set({ chat_api: "push" });
      return track(
        createQuickControls({
          ...defaultQcArgs(mount),
          transcript: createChatHistoryStore(),
          sessionStore: createSessionStore(),
          sessionDiagnostics: createSessionDiagnosticsStore(),
          endpointsSettings,
          delegations,
          pushSocket,
        }),
      );
    }

    function lostEl(qc: { el: HTMLElement }): HTMLElement {
      return qc.el.querySelector<HTMLElement>(".yui-session__deleg-lost")!;
    }

    function rowsEl(qc: { el: HTMLElement }): HTMLElement {
      return qc.el.querySelector<HTMLElement>(".yui-session__deleg-rows")!;
    }

    it("shows the lost line above the rows while the socket is not ready", () => {
      const delegations = fakeDelegations([running("d-1", 60_000)]);
      const qc = buildPushQc(
        delegations,
        fakePushSocket({ kind: "reconnecting", delay_ms: 4_000 }),
      );
      act(() => qc.open());

      expect(delegEl(qc).hidden).toBe(false);
      expect(lostEl(qc).hidden).toBe(false);
      expect(lostEl(qc).textContent).toContain(t("deleg.chip_lost"));
      expect(rowsEl(qc).hidden).toBe(false);
      expect(rowTimes(qc)).toEqual(["1분"]);
    });

    it("leaves no status line outside the service sections, with the chat section holding exactly one", () => {
      const qc = buildPushQc(fakeDelegations(), fakePushSocket({ kind: "failed", code: 4401 }));
      act(() => qc.open());

      const outside = [...qc.el.querySelectorAll<HTMLElement>(".yui-chat-status")].filter(
        (line) => line.closest(".yui-svc") === null,
      );
      expect(outside).toHaveLength(0);
      expect(qc.el.querySelectorAll('.yui-svc[data-svc="chat"] .yui-chat-status')).toHaveLength(1);
    });

    it("shows the lost line with nothing on the list at all", () => {
      const qc = buildPushQc(fakeDelegations(), fakePushSocket({ kind: "failed", code: 4401 }));
      act(() => qc.open());

      expect(delegEl(qc).hidden).toBe(false);
      expect(lostEl(qc).hidden).toBe(false);
    });

    it("hides the lost line while the socket is ready", () => {
      const delegations = fakeDelegations([running("d-1", 60_000)]);
      const qc = buildPushQc(delegations, fakePushSocket());
      act(() => qc.open());

      expect(lostEl(qc).hidden).toBe(true);
      expect(rowsEl(qc).hidden).toBe(false);
      expect(rowTimes(qc)).toEqual(["1분"]);
    });

    it("drops the lost line once the socket returns", () => {
      const delegations = fakeDelegations();
      const pushSocket = fakePushSocket({ kind: "connecting" });
      const qc = buildPushQc(delegations, pushSocket);
      act(() => qc.open());

      expect(lostEl(qc).hidden).toBe(false);
      expect(rowsEl(qc).hidden).toBe(false);

      act(() => {
        pushSocket.emit({
          kind: "ready",
          chat_id: "yui-3f9a2c1d",
          base_url: "http://127.0.0.1:8646",
        });
      });
      act(() => {
        delegations.emit([running("d-1", 4 * 60_000)]);
      });

      expect(lostEl(qc).hidden).toBe(true);
      expect(rowsEl(qc).hidden).toBe(false);
      expect(rowTimes(qc)).toEqual(["4분"]);
    });
  });

  it("stops its subscription and minute timer on dispose", () => {
    const delegations = fakeDelegations([running("d-1", 60_000)]);
    const qc = buildQc(delegations);
    act(() => qc.open());
    dispose(qc);

    expect(delegations.listenerCount()).toBe(0);
    expect(() => vi.advanceTimersByTime(120_000)).not.toThrow();
  });

  describe("minute timer", () => {
    it("ticks while the panel was never opened", () => {
      const delegations = fakeDelegations();
      track(createQuickControls({ ...defaultQcArgs(mount), delegations }));

      act(() => {
        delegations.emit([running("d-1", 60_000)]);
      });
      act(() => {
        vi.advanceTimersByTime(60_000);
      });

      expect(delegations.refresh).toHaveBeenCalledOnce();
    });

    it("asks the mirror to refresh before it redraws the rows", () => {
      const delegations = fakeDelegations([running("d-1", 4 * 60_000)]);
      delegations.refresh.mockImplementation(() => {
        delegations.setSilently([running("d-2", 10 * 60_000)]);
      });
      const qc = buildQc(delegations);
      act(() => qc.open());
      expect(rowTimes(qc)).toEqual(["4분"]);

      act(() => {
        vi.advanceTimersByTime(60_000);
      });

      expect(rowTimes(qc)).toEqual(["11분"]);
    });

    it("does not arm after dispose", () => {
      const delegations = fakeDelegations();
      const qc = buildQc(delegations);
      act(() => qc.open());
      dispose(qc);

      act(() => {
        delegations.emit([running("d-1", 60_000)]);
      });
      act(() => {
        vi.advanceTimersByTime(120_000);
      });

      expect(delegations.refresh).not.toHaveBeenCalled();
    });
  });
});

describe("createQuickControls — session section", () => {
  let mount: HTMLElement;
  let sessionDiagnostics: ReturnType<typeof createSessionDiagnosticsStore>;
  let sessionStore: ReturnType<typeof createSessionStore>;

  beforeEach(() => {
    let rafId = 0;
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return ++rafId;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    mount = document.createElement("div");
    document.body.appendChild(mount);
    sessionDiagnostics = createSessionDiagnosticsStore();
    sessionStore = createSessionStore();
    try {
      globalThis.localStorage?.clear();
    } catch {
      /* Ignore environments without localStorage */
    }
    // Existing assertions pin Korean copy/selectors; render the panel in ko.
    setLocale("ko");
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  function buildQc(extra?: Partial<Parameters<typeof createQuickControls>[0]>) {
    // The session section sits on the History page, which renders with a transcript.
    return track(
      createQuickControls({
        ...defaultQcArgs(mount),
        transcript: createChatHistoryStore(),
        sessionDiagnostics,
        sessionStore,
        ...extra,
      }),
    );
  }

  it("renders the session section", () => {
    const qc = buildQc();
    act(() => qc.open());
    expect(qc.el.querySelector(".yui-session")).not.toBeNull();
  });

  it("keeps only the occupancy stat — the start-fresh action left for the History tab", () => {
    const qc = buildQc();
    act(() => qc.open());

    const section = qc.el.querySelector<HTMLElement>(".yui-session")!;
    expect(section.querySelector(".yui-session__stat")).not.toBeNull();
    expect(section.querySelector(".yui-session__action")).toBeNull();
    expect(section.querySelector(".yui-session__reset")).toBeNull();
    expect(section.querySelector(".yui-confirm")).toBeNull();
  });

  it("renders used/max and percent from the diagnostics store", () => {
    act(() => {
      sessionDiagnostics.setUsage(18200, 200000);
    });
    const qc = buildQc();
    act(() => qc.open());

    const value = qc.el.querySelector<HTMLElement>(".yui-session__value")!;
    expect(value.textContent).toContain("18.2K");
    expect(value.textContent).toContain("200K");
    const pct = qc.el.querySelector<HTMLElement>(".yui-session__value .pct")!;
    expect(pct.textContent).toContain("9%");
    const fill = qc.el.querySelector<HTMLElement>(".yui-meter__fill")!;
    expect(fill.style.width).toBe("9%");
  });

  it("handles a null contextWindow gracefully (no bar, muted readout)", () => {
    act(() => {
      sessionDiagnostics.setUsage(18200, null);
    });
    const qc = buildQc();
    act(() => qc.open());

    expect(qc.el.querySelector(".yui-meter")).toBeNull();
    const value = qc.el.querySelector<HTMLElement>(".yui-session__value")!;
    expect(value.querySelector(".pct")).toBeNull();
    // still shows the used count formatted
    expect(value.textContent).toContain("18.2K");
  });

  it("live-updates the readout when the diagnostics store notifies while open", () => {
    const qc = buildQc();
    act(() => qc.open());

    act(() => {
      sessionDiagnostics.setUsage(100000, 200000);
    });

    const value = qc.el.querySelector<HTMLElement>(".yui-session__value")!;
    expect(value.textContent).toContain("100K");
    expect(qc.el.querySelector<HTMLElement>(".yui-session__value .pct")!.textContent).toContain(
      "50%",
    );
  });
});
