// @vitest-environment jsdom

import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createContextHistory } from "../../../io/chat/conversation/context-history";
import { createContextWordingSettings } from "../../../settings/backend/context-wording-settings";
import { createEndpointsSettings } from "../../../settings/backend/endpoints-settings";
import { setLocale } from "../../../ui/i18n";
import { createDevtoolsShell } from "./shell";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("Advanced Settings", () => {
  let shell: ReturnType<typeof createDevtoolsShell> | null = null;

  async function openAdvanced(contextWordingSettings = createContextWordingSettings()) {
    document.body.innerHTML = '<div id="app"></div>';
    const created = createDevtoolsShell({
      mount: document.querySelector("#app")!,
      history: createContextHistory(),
      endpointsSettings: createEndpointsSettings(),
      contextWordingSettings,
      loadMotionPreview: vi.fn(async () => ({ dispose: vi.fn() })),
    });
    shell = created;
    await act(() => created.activate("advanced"));
    return { created, contextWordingSettings };
  }

  beforeEach(() => setLocale("en"));
  afterEach(() => {
    act(() => shell?.dispose());
    shell = null;
    document.body.innerHTML = "";
  });

  it("shows no context window field or Limits heading", async () => {
    await openAdvanced();

    expect(screen.queryByLabelText("Context window (tokens)")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Limits" })).toBeNull();
  });

  it("renders localized heading, labels, sub-lines, and placeholders", async () => {
    setLocale("ja");
    await openAdvanced();

    expect(document.body.textContent).toContain("クライアントコンテキストの文言");
    expect(screen.queryByRole("textbox", { name: "アプリ切り替えトリガー見出し" })).not.toBeNull();
  });

  it("renders all 14 context-wording fields grouped under Triggers and Status & waiting with locked prefixes and default placeholders", async () => {
    await openAdvanced();

    expect(screen.queryByRole("heading", { name: "Client context wording" })).not.toBeNull();
    expect(screen.queryByText("Triggers")).not.toBeNull();
    expect(screen.queryByText("Status & waiting")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Reset all" })).toBeNull();

    const appSwitched = screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: "App switched trigger headline",
    });
    expect(appSwitched.placeholder).toBe(
      "the user {{left_clause}}has been in the frontmost app for {{dwell_min}}min",
    );
    expect(screen.queryByRole("textbox", { name: "Long session trigger headline" })).not.toBeNull();
    expect(screen.queryByRole("textbox", { name: "Cue note wording" })).not.toBeNull();

    expect(screen.getAllByText("Locked prefix:")).toHaveLength(14);
    expect(screen.getByText("trigger: screen app_switched;")).not.toBeNull();
    expect(screen.getByText("cue note")).not.toBeNull();
    expect(screen.getByText("screenshot source: <source>")).not.toBeNull();
    expect(screen.getByText("mood direction:")).not.toBeNull();

    const waitedOne = screen.queryByRole<HTMLTextAreaElement>("textbox", {
      name: "Waiting list intro (one)",
    });
    expect(waitedOne).not.toBeNull();
    expect(waitedOne!.placeholder).toBe(
      "1 candidate is still open; the character has not spoken to it yet and may take it up or not",
    );

    const moodDirection = screen.queryByRole<HTMLTextAreaElement>("textbox", {
      name: "Mood direction",
    });
    expect(moodDirection).not.toBeNull();
    expect(moodDirection!.placeholder).toBe(
      "Optional guidance for how the character carries her current mood (leave empty to omit)",
    );
  });

  it("preserves trailing space and newline in the raw draft while persisting trimmed overrides, with live Edited and Reset to default", async () => {
    const wording = createContextWordingSettings();
    await openAdvanced(wording);

    const row = screen.getByRole("group", { name: "Cue note wording" });
    const textarea = within(row).getByRole<HTMLTextAreaElement>("textbox", {
      name: "Cue note wording",
    });

    fireEvent.change(textarea, { target: { value: "note: {{context}}\n " } });
    expect(textarea.value).toBe("note: {{context}}\n ");
    expect(wording.get()).toEqual({ cue_note: "note: {{context}}" });
    expect(within(row).queryByText("Edited")).not.toBeNull();

    const resetRow = within(row).getByRole("button", { name: "Reset to default" });
    fireEvent.click(resetRow);
    expect(wording.get()).toEqual({});
    expect(textarea.value).toBe("");
    expect(within(row).queryByText("Edited")).toBeNull();
  });

  it("inserts a clicked {{var}} chip at the cursor selection and restores focus and caret", async () => {
    const wording = createContextWordingSettings();
    await openAdvanced(wording);

    const textarea = screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: "App switched trigger headline",
    });
    fireEvent.change(textarea, { target: { value: "user in now" } });
    textarea.focus();
    textarea.setSelectionRange(7, 7);

    const chip = screen.getByRole("button", {
      name: "Insert {{app}} into App switched trigger headline",
    });
    fireEvent.click(chip);

    expect(textarea.value).toBe("user in {{app}} now");
    expect(wording.get()).toEqual({ screen_app_switched: "user in {{app}} now" });
    expect(document.activeElement).toBe(textarea);
    expect(textarea.selectionStart).toBe(15);
    expect(textarea.selectionEnd).toBe(15);
  });

  it("warns without blocking when an unknown or spaced placeholder is typed", async () => {
    const wording = createContextWordingSettings();
    await openAdvanced(wording);

    const row = screen.getByRole("group", { name: "Cue note wording" });
    const textarea = within(row).getByRole<HTMLTextAreaElement>("textbox", {
      name: "Cue note wording",
    });

    fireEvent.change(textarea, { target: { value: "{{ Context }} {{bogus}}" } });
    expect(wording.get()).toEqual({ cue_note: "{{ Context }} {{bogus}}" });
    const warn = within(row).getByRole("status");
    expect(warn.textContent).toContain("{{ Context }}");
    expect(warn.textContent).toContain("{{bogus}}");
    expect(warn.textContent).toContain("{{context}}");
  });

  it("resets all overrides and clears drafts on Reset all and on external store resets", async () => {
    const wording = createContextWordingSettings();
    await openAdvanced(wording);

    const cue = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Cue note wording" });
    const waited = screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: "Waiting list intro (several)",
    });
    fireEvent.change(cue, { target: { value: "custom cue " } });
    fireEvent.change(waited, { target: { value: "{{count}} open" } });

    fireEvent.click(screen.getByRole("button", { name: "Reset all" }));
    expect(wording.get()).toEqual({});
    expect(cue.value).toBe("");
    expect(waited.value).toBe("");
    expect(screen.queryByRole("button", { name: "Reset all" })).toBeNull();

    // External store update also syncs the draft.
    act(() => wording.setField("cue_note", "from peer"));
    expect(cue.value).toBe("from peer");
    act(() => wording.resetAll());
    expect(cue.value).toBe("");
  });
});
