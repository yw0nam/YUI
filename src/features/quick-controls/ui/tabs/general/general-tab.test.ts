// @vitest-environment jsdom
// The General tab through the panel: what stands in view, and what a click on each kind of row opens.

import { fireEvent, within } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChatHistoryStore } from "../../../../../io/chat/conversation/chat-history-store";
import { createSessionDiagnosticsStore } from "../../../../../io/chat/conversation/session-diagnostics";
import { createThemeSettings } from "../../../../../settings/appearance/theme-settings";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs } from "../../test-helpers";
import { rowNamed, rowsInView, sentencesInView } from "../rest-test-helpers";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("the General tab", () => {
  const open: { dispose(): void }[] = [];

  beforeEach(() => {
    localStorage.clear();
    setLocale("en");
  });
  afterEach(() => {
    act(() => {
      for (const qc of open.splice(0)) qc.dispose();
    });
    document.body.innerHTML = "";
  });

  function build() {
    const mount = document.body.appendChild(document.createElement("div"));
    const transcript = createChatHistoryStore();
    transcript.append({ role: "user", text: "Morning", ts: Date.now() });
    transcript.append({ role: "assistant", text: "Morning!", ts: Date.now() });
    const themeSettings = createThemeSettings({ storage: { load: () => null, save: () => {} } });
    const onGuide = vi.fn();
    const onReplay = vi.fn();
    const onOpenDevtools = vi.fn();
    const qc = createQuickControls({
      ...defaultQcArgs(mount),
      themeSettings,
      transcript,
      sessionDiagnostics: createSessionDiagnosticsStore(),
      onGuide,
      onReplayFirstConversation: onReplay,
      onOpenDevtools,
    });
    open.push(qc);
    act(() => qc.open({ page: "general" }));
    const panel = qc.el.querySelector<HTMLElement>("#yui-panel-general")!;
    return { qc, panel, transcript, themeSettings, onGuide, onReplay, onOpenDevtools };
  }

  it("shows the display, the user, the conversations and the help, each as a name with its value, and no sentence", () => {
    const { panel } = build();

    expect(rowsInView(panel)).toEqual([
      "Language | English",
      "Theme | Follow system",
      "Text size | 100%",
      "What they call me",
      "Past conversations 2 messages",
      "New conversation | Start fresh",
      "Help",
    ]);
    expect(sentencesInView(panel)).toEqual([]);
  });

  it("names the themes by day and night", () => {
    const { panel, themeSettings } = build();
    const theme = within(panel).queryByRole("radiogroup", { name: "Theme" });
    expect(theme).not.toBeNull();

    expect([...theme!.querySelectorAll("[role=radio]")].map((r) => r.textContent)).toEqual([
      "Follow system",
      "Day",
      "Night",
    ]);
    fireEvent.click(within(theme!).getByRole("radio", { name: "Night" }));
    expect(themeSettings.get()).toEqual({ theme: "hearth" });
  });

  it("opens the past conversations in place, and counts a new message while closed", () => {
    const { panel, transcript } = build();
    const row = rowNamed(panel, "Past conversations");
    expect(row?.open).toBe(false);

    act(() => {
      transcript.append({ role: "user", text: "One more", ts: Date.now() });
    });
    expect(row?.querySelector("summary")?.textContent).toBe("Past conversations 3 messages");

    fireEvent.click(row!.querySelector("summary")!);

    expect(row!.querySelectorAll(".yui-hist__turn")).toHaveLength(3);
    expect(row!.querySelector(".yui-session__label")?.textContent).toBe("Context");
    expect(sentencesInView(row!)).toEqual(["Last 200 messages · stored on this device only"]);
  });

  it("says that past chats stay before it starts a new conversation", () => {
    const { panel, transcript } = build();

    const start = within(panel).queryByRole("button", { name: "Start fresh" });
    expect(start).not.toBeNull();
    fireEvent.click(start!);
    const question = panel.querySelector<HTMLElement>(".yui-confirm");
    expect([question?.hidden, question?.querySelector(".yui-confirm__q")?.textContent]).toEqual([
      false,
      "Start over? Past chats stay.",
    ]);
    expect(transcript.sessions()).toHaveLength(1);
  });

  it("opens the three helps in place, and each asks for its own", () => {
    const { panel, onGuide, onReplay } = build();
    const row = rowNamed(panel, "Help");
    expect(row?.open).toBe(false);

    fireEvent.click(row!.querySelector("summary")!);

    expect(rowsInView(row!)).toEqual([
      "Controls | Ask",
      "What she can do | Ask",
      "First conversation | Replay",
    ]);
    fireEvent.click(within(row!).getAllByRole("button", { name: "Ask" })[0]!);
    fireEvent.click(within(row!).getByRole("button", { name: "Replay the first conversation" }));
    expect(onGuide.mock.calls).toEqual([["controls", "How do I control YUI?"]]);
    expect(onReplay).toHaveBeenCalledOnce();
  });

  it("holds Developer Tools alone in Advanced", () => {
    const { panel, onOpenDevtools } = build();
    const fold = panel.querySelector<HTMLDetailsElement>("details.yui-tabadvanced__fold")!;
    expect(fold.querySelector("summary")?.textContent).toBe("Advanced · 1");

    fireEvent.click(fold.querySelector("summary")!);

    expect(rowsInView(fold)).toEqual(["Developer Tools | Open"]);
    fireEvent.click(within(fold).getByRole("button", { name: "Open" }));
    expect(onOpenDevtools).toHaveBeenCalledOnce();
  });
});
