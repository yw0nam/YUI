// @vitest-environment jsdom
// History tab session accordion over the persisted transcript.

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_CARD, type PersonaConfig } from "../../../../config/validators/persona/types";
import { createChatHistoryStore } from "../../../../io/chat/conversation/chat-history-store";
import { createSessionDiagnosticsStore } from "../../../../io/chat/conversation/session-diagnostics";
import { createSessionStore } from "../../../../io/chat/conversation/session-store";
import {
  createSignalHistoryStore,
  type SignalRecord,
} from "../../../../io/chat/conversation/signal-history-store";
import { setLocale } from "../../../../ui/i18n";
import { createQuickControls } from "../quick-controls";
import { defaultQcArgs, keyboardFocus, shownTip } from "../test-helpers";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const qcs: ReturnType<typeof createQuickControls>[] = [];
const track = (qc: ReturnType<typeof createQuickControls>) => {
  qcs.push(qc);
  return qc;
};

afterEach(() => {
  act(() => {
    for (const qc of qcs.splice(0)) qc.dispose();
  });
  document.body.innerHTML = "";
});

function seedStore() {
  const store = createChatHistoryStore();
  // older session
  store.append({
    role: "user",
    text: "vLLM 서버 올리는 것 좀 도와줘",
    ts: Date.parse("2026-08-12T07:40:00Z"),
  });
  store.append({
    role: "assistant",
    text: "포트부터 확인해보자",
    ts: Date.parse("2026-08-12T07:41:00Z"),
  });
  store.startNewSession(Date.parse("2026-08-13T09:10:00Z"));
  // current session
  store.append({
    role: "user",
    text: "방금 그 빌드 왜 실패했어?",
    ts: Date.parse("2026-08-13T09:12:00Z"),
  });
  store.append({
    role: "assistant",
    text: "cargo fmt 미적용이 원인이야",
    ts: Date.parse("2026-08-13T09:13:00Z"),
  });
  return store;
}

describe("createQuickControls — history tab", () => {
  let mount: HTMLElement;

  beforeEach(() => {
    let rafId = 0;
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return ++rafId;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    mount = document.createElement("div");
    document.body.appendChild(mount);
    try {
      globalThis.localStorage?.clear();
    } catch {
      /* Ignore environments without localStorage */
    }
    setLocale("en");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function buildQc(extra?: Partial<Parameters<typeof createQuickControls>[0]>) {
    return track(createQuickControls({ ...defaultQcArgs(mount), ...extra }));
  }

  it("closes the character's pages with a history tab, wired to its own panel, when a transcript is injected", () => {
    const qc = buildQc({ transcript: seedStore() });
    act(() => qc.open());

    const tabs = Array.from(qc.el.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs).toHaveLength(11);
    expect(qc.el.querySelectorAll('[role="tabpanel"]')).toHaveLength(11);

    const histTab = tabs[4];
    expect(histTab.id).toBe("yui-tab-hist");
    expect(histTab.getAttribute("aria-label")).toBe("History");
    keyboardFocus(histTab);
    expect(shownTip()).toBe("History");
    expect(histTab.hasAttribute("title")).toBe(false);
    const panel = qc.el.querySelector<HTMLElement>(`#${histTab.getAttribute("aria-controls")}`)!;
    expect(panel.getAttribute("aria-labelledby")).toBe(histTab.id);
  });

  it("omits the history tab when no transcript is injected", () => {
    const qc = buildQc();
    act(() => qc.open());

    expect(qc.el.querySelectorAll('[role="tab"]')).toHaveLength(10);
    expect(qc.el.querySelector(".yui-hist")).toBeNull();
  });

  it("End key selects the general tab, which closes the rail after history", async () => {
    const qc = buildQc({ transcript: seedStore() });
    act(() => qc.open());

    const tabs = Array.from(qc.el.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    tabs[0].focus();
    await act(async () => {
      fireEvent.keyDown(tabs[0], { key: "End" });
    });

    expect(tabs.map((tab) => tab.id).at(-1)).toBe("yui-tab-general");
    expect(tabs[10].getAttribute("aria-selected")).toBe("true");
  });

  it("renders one row per session, newest first, with message counts", () => {
    const qc = buildQc({ transcript: seedStore() });
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLButtonElement>(".yui-hist__sess"));
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelector(".yui-hist__sess-count")!.textContent).toContain("2");
    expect(rows[1].querySelector(".yui-hist__sess-count")!.textContent).toContain("2");
  });

  const signalRecord = (turn_id: string, ts: number, said: string | null): SignalRecord => ({
    turn_id,
    event_id: `e-${turn_id}`,
    source: "gh",
    event_type: "ci.failed",
    label: "CI failed on main",
    delivery: "urgent",
    ts,
    said,
    occurred_at: 1,
  });

  it("shows a silent signal turn as its own row with the source line and Did not speak, counted in the session", () => {
    const signalHistory = createSignalHistoryStore();
    signalHistory.append([signalRecord("t9", Date.parse("2026-08-13T09:14:00Z"), null)]);
    const qc = buildQc({ transcript: seedStore(), signalHistory });
    act(() => qc.open());

    const row = qc.el.querySelector<HTMLElement>(".yui-hist__turn.is-signal")!;
    expect(row.querySelector(".yui-hist__say.is-silent")!.textContent).toBe("Did not speak");
    expect(row.querySelector(".yui-signal-line__text")!.textContent).toBe("CI failed on main");
    expect(
      qc.el.querySelectorAll(".yui-hist__sess")[0].querySelector(".yui-hist__sess-count")!
        .textContent,
    ).toBe("3 messages");
  });

  it("folds a signal record into the assistant row of its turn without an extra row", () => {
    const store = createChatHistoryStore();
    const ts = Date.parse("2026-08-13T09:12:00Z");
    store.append({ role: "assistant", text: "CI is red", ts, turn_id: "t1" });
    const signalHistory = createSignalHistoryStore();
    signalHistory.append([signalRecord("t1", ts - 1000, "CI is red")]);
    const qc = buildQc({ transcript: store, signalHistory });
    act(() => qc.open());

    const rows = qc.el.querySelectorAll(".yui-hist__turn");
    expect(rows).toHaveLength(1);
    expect(rows[0].classList.contains("is-signal")).toBe(false);
    expect(rows[0].querySelector(".yui-hist__source .yui-signal-line__src")!.textContent).toBe(
      "gh",
    );
  });

  it("uses the singular form in English at n=1 and the plural form at n=2", () => {
    const store = createChatHistoryStore();
    store.append({
      role: "user",
      text: "hi",
      ts: Date.parse("2026-08-13T09:12:00Z"),
    });
    const qc = buildQc({ transcript: store });
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLButtonElement>(".yui-hist__sess"));
    expect(rows).toHaveLength(1);
    expect(rows[0].querySelector(".yui-hist__sess-count")!.textContent).toBe("1 message");

    act(() =>
      store.append({ role: "assistant", text: "hello", ts: Date.parse("2026-08-13T09:13:00Z") }),
    );

    expect(
      qc.el.querySelectorAll(".yui-hist__sess")[0].querySelector(".yui-hist__sess-count")!
        .textContent,
    ).toBe("2 messages");
  });

  it("expands the current session by default and collapses the older ones", () => {
    const qc = buildQc({ transcript: seedStore() });
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLButtonElement>(".yui-hist__sess"));
    expect(rows[0].getAttribute("aria-expanded")).toBe("true");
    expect(rows[1].getAttribute("aria-expanded")).toBe("false");

    const groups = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-hist__sess-group"));
    expect(groups[0].classList.contains("is-open")).toBe(true);
    expect(groups[0].querySelectorAll(".yui-hist__turn")).toHaveLength(2);
    expect(groups[1].querySelectorAll(".yui-hist__turn")).toHaveLength(0);
  });

  it("shows a first-utterance preview on collapsed session rows only", () => {
    const qc = buildQc({ transcript: seedStore() });
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLButtonElement>(".yui-hist__sess"));
    expect(rows[0].querySelector(".yui-hist__sess-preview")).toBeNull();
    expect(rows[1].querySelector(".yui-hist__sess-preview")!.textContent).toContain(
      "vLLM 서버 올리는 것 좀 도와줘",
    );
  });

  it("clicking a collapsed session expands it in place", () => {
    const qc = buildQc({ transcript: seedStore() });
    act(() => qc.open());

    act(() => qc.el.querySelectorAll<HTMLButtonElement>(".yui-hist__sess")[1].click());

    const rows = Array.from(qc.el.querySelectorAll<HTMLButtonElement>(".yui-hist__sess"));
    expect(rows[1].getAttribute("aria-expanded")).toBe("true");
    const groups = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-hist__sess-group"));
    expect(groups[1].querySelectorAll(".yui-hist__turn")).toHaveLength(2);
    // the current session stays open — sessions toggle independently
    expect(rows[0].getAttribute("aria-expanded")).toBe("true");
  });

  it("keeps focus on the session row it just toggled", () => {
    const qc = buildQc({ transcript: seedStore() });
    act(() => qc.open());

    const row = qc.el.querySelectorAll<HTMLButtonElement>(".yui-hist__sess")[1];
    row.focus();
    act(() => row.click());

    const after = qc.el.querySelectorAll<HTMLButtonElement>(".yui-hist__sess")[1];
    expect(document.activeElement).toBe(after);
  });

  it("points each session row at the turn log it discloses", () => {
    const qc = buildQc({ transcript: seedStore() });
    act(() => qc.open());

    const row = qc.el.querySelector<HTMLButtonElement>(".yui-hist__sess")!;
    const log = qc.el.querySelector<HTMLElement>(".yui-hist__log")!;
    expect(row.getAttribute("aria-controls")).toBe(log.id);
    expect(log.getAttribute("role")).toBe("region");
    expect(log.getAttribute("aria-labelledby")).toBe(row.id);
  });

  it("clicking the open current session collapses it", () => {
    const qc = buildQc({ transcript: seedStore() });
    act(() => qc.open());

    const row = qc.el.querySelector<HTMLButtonElement>(".yui-hist__sess")!;
    act(() => row.click());

    const after = qc.el.querySelector<HTMLButtonElement>(".yui-hist__sess")!;
    expect(after.getAttribute("aria-expanded")).toBe("false");
    expect(qc.el.querySelector(".yui-hist__turn")).toBeNull();
  });

  it.each([
    { preset: { id: "yangyang", name: "Yangyang" }, who: "Yangyang" },
    { preset: { id: "default", name: "default" }, who: "Yui" },
  ])("labels the character's turns with its effective name ($who), in the accent color", ({
    preset,
    who,
  }) => {
    localStorage.setItem("yui.presets", JSON.stringify({ active: preset.id, list: [preset] }));
    const card = { ...EMPTY_CARD, name: "Yui" };
    const persona: PersonaConfig = {
      framing: { en: "f", ja: "f", ko: "f" },
      user_fallback: { en: "User", ja: "User", ko: "User" },
      cards: { en: card, ja: card, ko: card },
    };
    const qc = buildQc({ transcript: seedStore(), getPersona: () => persona });
    act(() => qc.open());

    const turns = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-hist__turn"));
    expect(turns[0].classList.contains("is-yui")).toBe(false);
    expect(turns[1].classList.contains("is-yui")).toBe(true);
    expect(turns[0].querySelector(".yui-hist__who")!.textContent).toBe("You");
    expect(turns[1].querySelector(".yui-hist__who")!.textContent).toBe(who);
    expect(turns[0].querySelector(".yui-hist__say")!.textContent).toBe("방금 그 빌드 왜 실패했어?");
    expect(turns[0].querySelector(".yui-hist__ts")!.textContent).toMatch(/^\d{2}:\d{2}$/);
  });

  it("renders user text as plain text — markup is never injected", () => {
    const store = createChatHistoryStore();
    store.append({ role: "user", text: "<img src=x onerror=alert(1)> **bold**", ts: 1 });
    const qc = buildQc({ transcript: store });
    act(() => qc.open());

    const say = qc.el.querySelector<HTMLElement>(".yui-hist__say")!;
    expect(say.querySelector("img")).toBeNull();
    expect(say.querySelector("strong")).toBeNull();
    expect(say.textContent).toBe("<img src=x onerror=alert(1)> **bold**");
  });

  it("live-updates when a turn is appended to the store", () => {
    const store = seedStore();
    const qc = buildQc({ transcript: store });
    act(() => qc.open());
    expect(qc.el.querySelectorAll(".yui-hist__turn")).toHaveLength(2);

    act(() =>
      store.append({ role: "user", text: "하나 더", ts: Date.parse("2026-08-13T09:20:00Z") }),
    );

    expect(qc.el.querySelectorAll(".yui-hist__turn")).toHaveLength(3);
    expect(qc.el.querySelectorAll(".yui-hist__sess")[0].textContent).toContain("3");
  });

  it("live-updates when a new session boundary is written", () => {
    const store = seedStore();
    const qc = buildQc({ transcript: store });
    act(() => qc.open());
    expect(qc.el.querySelectorAll(".yui-hist__sess")).toHaveLength(2);

    act(() => store.startNewSession(Date.parse("2026-08-13T10:00:00Z")));

    expect(qc.el.querySelectorAll(".yui-hist__sess")).toHaveLength(3);
    expect(qc.el.querySelectorAll(".yui-hist__turn")).toHaveLength(0);
  });

  it("renders the storage footnote", () => {
    const qc = buildQc({ transcript: seedStore() });
    act(() => qc.open());

    const foot = qc.el.querySelector<HTMLElement>(".yui-hist__foot")!;
    expect(foot.textContent).toContain("200");
  });

  it("shows an empty note when nothing has been said yet", () => {
    const qc = buildQc({ transcript: createChatHistoryStore() });
    act(() => qc.open());

    expect(qc.el.querySelector(".yui-hist__turn")).toBeNull();
    expect(qc.el.querySelector(".yui-hist__empty")).not.toBeNull();
  });
});

describe("createQuickControls — start fresh action in the History tab", () => {
  let mount: HTMLElement;
  let sessionStore: ReturnType<typeof createSessionStore>;
  let sessionDiagnostics: ReturnType<typeof createSessionDiagnosticsStore>;

  beforeEach(() => {
    let rafId = 0;
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return ++rafId;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    mount = document.createElement("div");
    document.body.appendChild(mount);
    sessionStore = createSessionStore();
    sessionDiagnostics = createSessionDiagnosticsStore();
    setLocale("en");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function buildQc(extra?: Partial<Parameters<typeof createQuickControls>[0]>) {
    return track(
      createQuickControls({
        ...defaultQcArgs(mount),
        sessionStore,
        sessionDiagnostics,
        transcript: seedStore(),
        ...extra,
      }),
    );
  }

  it("renders the action under the session list", () => {
    const qc = buildQc();
    act(() => qc.open());

    const panel = qc.el.querySelector<HTMLElement>("#yui-panel-hist")!;
    const action = panel.querySelector<HTMLElement>(".yui-hist__action")!;
    expect(action).not.toBeNull();
    expect(action.querySelector(".yui-session__action-label")!.textContent).toBe("Start fresh");
    expect(action.querySelector(".yui-session__action-sub")!.textContent).toBe(
      "Start a new conversation. Everything so far stays in the list above.",
    );
    expect(action.querySelector(".yui-session__reset")).not.toBeNull();
    expect(action.querySelector<HTMLElement>(".yui-confirm")!.hidden).toBe(true);
    // it sits after the session list, not before it
    expect(
      panel.querySelector(".yui-hist")!.compareDocumentPosition(action) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("omits the action when the reset stores are absent", () => {
    const qc = track(createQuickControls({ ...defaultQcArgs(mount), transcript: seedStore() }));
    act(() => qc.open());

    expect(qc.el.querySelector("#yui-panel-hist")).not.toBeNull();
    expect(qc.el.querySelector(".yui-hist__action")).toBeNull();
    expect(qc.el.querySelector(".yui-session__reset")).toBeNull();
  });

  it("confirming runs the one reset path: session id, diagnostics, transcript boundary", () => {
    sessionStore.set("resp_x"); // populate so clear() actually fires
    sessionDiagnostics.setUsage(50000, 200000);
    const clearSession = vi.spyOn(sessionStore, "clear");
    const clearDiag = vi.spyOn(sessionDiagnostics, "clear");
    const transcript = seedStore();
    const startNewSession = vi.spyOn(transcript, "startNewSession");

    const qc = buildQc({ transcript });
    act(() => qc.open());

    const confirm = qc.el.querySelector<HTMLElement>(".yui-hist__action .yui-confirm")!;
    const reset = qc.el.querySelector<HTMLButtonElement>(".yui-hist__action .yui-session__reset")!;
    expect(confirm.hidden).toBe(true);
    act(() => reset.click());
    // the confirm takes the link's place rather than stacking under it
    expect(confirm.hidden).toBe(false);
    expect(reset.hidden).toBe(true);

    act(() =>
      qc.el.querySelector<HTMLButtonElement>(".yui-hist__action .yui-session__confirm")!.click(),
    );

    expect(clearSession).toHaveBeenCalledTimes(1);
    expect(clearDiag).toHaveBeenCalledTimes(1);
    expect(startNewSession).toHaveBeenCalledTimes(1);
    expect(qc.el.querySelector<HTMLElement>(".yui-hist__action .yui-confirm")!.hidden).toBe(true);
    expect(reset.hidden).toBe(false);
  });

  it("announces the reset after the transcript boundary is written", () => {
    const transcript = seedStore();
    const order: string[] = [];
    vi.spyOn(transcript, "startNewSession").mockImplementation(() => order.push("boundary"));
    const qc = buildQc({ transcript, announceSessionReset: () => order.push("announce") });
    act(() => qc.open());

    act(() =>
      qc.el.querySelector<HTMLButtonElement>(".yui-hist__action .yui-session__reset")!.click(),
    );
    act(() =>
      qc.el.querySelector<HTMLButtonElement>(".yui-hist__action .yui-session__confirm")!.click(),
    );

    expect(order).toEqual(["boundary", "announce"]);
  });

  it("cancelling dismisses the confirm without resetting anything", () => {
    sessionStore.set("resp_y");
    const clearSession = vi.spyOn(sessionStore, "clear");
    const transcript = seedStore();
    const startNewSession = vi.spyOn(transcript, "startNewSession");

    const qc = buildQc({ transcript });
    act(() => qc.open());

    act(() =>
      qc.el.querySelector<HTMLButtonElement>(".yui-hist__action .yui-session__reset")!.click(),
    );
    act(() =>
      qc.el.querySelector<HTMLButtonElement>(".yui-hist__action .yui-session__cancel")!.click(),
    );

    expect(clearSession).not.toHaveBeenCalled();
    expect(startNewSession).not.toHaveBeenCalled();
    expect(qc.el.querySelector<HTMLElement>(".yui-hist__action .yui-confirm")!.hidden).toBe(true);
  });

  it("shows the new boundary in the list right after a confirmed reset", () => {
    const transcript = seedStore();
    const qc = buildQc({ transcript });
    act(() => qc.open());
    expect(qc.el.querySelectorAll(".yui-hist__sess")).toHaveLength(2);

    act(() =>
      qc.el.querySelector<HTMLButtonElement>(".yui-hist__action .yui-session__reset")!.click(),
    );
    act(() =>
      qc.el.querySelector<HTMLButtonElement>(".yui-hist__action .yui-session__confirm")!.click(),
    );

    const rows = Array.from(qc.el.querySelectorAll<HTMLButtonElement>(".yui-hist__sess"));
    expect(rows).toHaveLength(3);
    // the fresh current session is on top, open and empty; the closed one keeps its turns
    expect(rows[0].getAttribute("aria-expanded")).toBe("true");
    expect(qc.el.querySelector(".yui-hist__empty")).not.toBeNull();
    expect(rows[1].querySelector(".yui-hist__sess-count")!.textContent).toContain("2");
  });
});

describe("createQuickControls — start fresh keeps the transcript", () => {
  let mount: HTMLElement;

  beforeEach(() => {
    let rafId = 0;
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return ++rafId;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    mount = document.createElement("div");
    document.body.appendChild(mount);
    setLocale("en");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("start fresh opens a new session group instead of erasing prior turns", () => {
    const store = createChatHistoryStore();
    store.append({ role: "user", text: "keep me", ts: 1 });
    const qc = track(
      createQuickControls({
        ...defaultQcArgs(mount),
        sessionStore: createSessionStore(),
        sessionDiagnostics: createSessionDiagnosticsStore(),
        transcript: store,
      }),
    );
    act(() => qc.open());

    act(() => qc.el.querySelector<HTMLButtonElement>(".yui-session__reset")!.click());
    act(() => qc.el.querySelector<HTMLButtonElement>(".yui-session__confirm")!.click());

    expect(store.entriesAfterLastBoundary()).toEqual([]);
    expect(store.sessions()).toHaveLength(2);
    expect(store.sessions()[1].entries[0].text).toBe("keep me");
  });
});
