// @vitest-environment jsdom
import { within } from "@testing-library/dom";
import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ThingsAvailability, ThingsPick } from "../../../io/bridge/message/things";
import { setLocale } from "../../../ui/i18n";
import { INTERACTIVE_OVERLAY_SELECTORS } from "../../../ui/surfaces/interactive-overlay";
import type { PopoverHost } from "../../../ui/surfaces/popover-host";
import { createThingsPopover, type ThingsPopover } from "./things-popover";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface FakeHost {
  host: PopoverHost;
  form: HTMLFormElement;
  button: HTMLButtonElement;
  field: HTMLTextAreaElement;
  openLog: boolean[];
  closeCommandListCalls(): number;
  setBusy(value: boolean): void;
  openCommandList(): void;
  closeInput(): void;
}

function createFakeHost(): FakeHost {
  const form = document.createElement("form");
  const button = document.createElement("button");
  button.type = "button";
  const field = document.createElement("textarea");
  form.append(button, field);
  document.body.append(form);

  let busy = false;
  let closedCommandLists = 0;
  const busyListeners = new Set<(value: boolean) => void>();
  const cmdListeners = new Set<() => void>();
  const inputCloseListeners = new Set<() => void>();
  const fake: FakeHost = {
    form,
    button,
    field,
    openLog: [],
    closeCommandListCalls: () => closedCommandLists,
    setBusy(value) {
      busy = value;
      for (const cb of [...busyListeners]) cb(value);
    },
    openCommandList() {
      for (const cb of [...cmdListeners]) cb();
    },
    closeInput() {
      for (const cb of [...inputCloseListeners]) cb();
    },
    host: {
      form,
      button,
      focusField() {
        field.focus();
      },
      isBusy: () => busy,
      onBusyChange(cb) {
        busyListeners.add(cb);
        return () => busyListeners.delete(cb);
      },
      onCommandListOpen(cb) {
        cmdListeners.add(cb);
        return () => cmdListeners.delete(cb);
      },
      closeCommandList() {
        closedCommandLists += 1;
      },
      onInputClose(cb) {
        inputCloseListeners.add(cb);
        return () => inputCloseListeners.delete(cb);
      },
      setOpen(open) {
        fake.openLog.push(open);
      },
    },
  };
  return fake;
}

const created: ThingsPopover[] = [];

function setup(availability: ThingsAvailability = "agent") {
  const fake = createFakeHost();
  const picks: ThingsPick[] = [];
  const blurUnlisten = vi.fn();
  let triggerBlur: () => void = () => {};
  let popover: ThingsPopover | undefined;
  act(() => {
    popover = createThingsPopover({
      host: fake.host,
      onPick(pick) {
        picks.push(pick);
      },
      onWindowBlur(onBlur) {
        triggerBlur = onBlur;
        return Promise.resolve(blurUnlisten);
      },
    });
    popover.setAvailability(availability);
  });
  if (!popover) throw new Error("popover was not created");
  created.push(popover);
  return {
    ...fake,
    popover,
    picks,
    blurUnlisten,
    triggerWindowBlur: () => triggerBlur(),
    triggerInputClose: () => fake.closeInput(),
  };
}

beforeEach(() => {
  setLocale("en");
});

afterEach(() => {
  act(() => {
    for (const popover of created.splice(0)) popover.dispose();
  });
  document.body.replaceChildren();
});

describe("createThingsPopover", () => {
  it("wires menu-button ARIA, toggles on button click, opens from code, and tracks pointer vs instant motion", () => {
    const { form, button, openLog, closeCommandListCalls, popover } = setup();

    expect(button.getAttribute("aria-haspopup")).toBe("menu");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    const controlsId = button.getAttribute("aria-controls");
    expect(controlsId).toMatch(/^yui-things-pop-/);

    const pop = controlsId ? document.getElementById(controlsId) : null;
    expect(pop).not.toBeNull();
    expect(pop?.classList.contains("yui-things-pop")).toBe(true);
    expect(pop?.classList.contains("is-open")).toBe(false);
    expect(INTERACTIVE_OVERLAY_SELECTORS.some((sel) => pop?.matches(sel))).toBe(false);
    expect(within(form).queryByRole("menu")).toBeNull();

    fireEvent.click(button, { detail: 1 });
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(pop?.classList.contains("is-open")).toBe(true);
    expect(INTERACTIVE_OVERLAY_SELECTORS.some((sel) => pop?.matches(sel))).toBe(true);
    expect(pop?.classList.contains("is-instant")).toBe(false);
    expect(openLog).toEqual([true]);
    expect(closeCommandListCalls()).toBe(1);
    expect(document.activeElement).toBe(
      within(form).queryByRole("menuitem", { name: /Focus together/ }),
    );

    fireEvent.click(button, { detail: 1 });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(pop?.classList.contains("is-open")).toBe(false);
    expect(pop?.classList.contains("is-instant")).toBe(false);
    expect(openLog).toEqual([true, false]);

    fireEvent.click(button, { detail: 0 });
    expect(pop?.classList.contains("is-open")).toBe(true);
    expect(pop?.classList.contains("is-instant")).toBe(true);

    fireEvent.click(button, { detail: 0 });
    expect(pop?.classList.contains("is-open")).toBe(false);
    expect(pop?.classList.contains("is-instant")).toBe(true);

    act(() => popover.open());
    expect(pop?.classList.contains("is-open")).toBe(true);
    expect(pop?.classList.contains("is-instant")).toBe(true);
    expect(openLog).toEqual([true, false, true, false, true]);
  });

  it.each([
    ["Morning briefing", "Set up a morning briefing for me."],
    ["A reminder 5 min before a meeting", "Set up a reminder 5 minutes before each meeting."],
  ])("picks %s as a request, closes, and focuses the field", (label, expectedText) => {
    const { form, button, field, picks } = setup("agent");
    fireEvent.click(button, { detail: 1 });

    const row = within(form).queryByRole("menuitem", { name: new RegExp(label) });
    expect(row).not.toBeNull();
    expect(within(form).queryByRole("button", { name: "Connect an agent" })).toBeNull();

    if (row) fireEvent.click(row, { detail: 1 });

    expect(picks).toEqual([{ kind: "request", text: expectedText }]);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(field);
  });

  it.each([
    ["none", "Not connected yet.", "Connect an agent first"],
    ["plain", "Using a chat model without tools.", "Needs an agent with tools"],
  ] as const)("in %s availability shows the banner outside the menu, keeps disabled request rows focusable and inert, and picks connect without moving focus", (availability, stateText, needText) => {
    const { form, button, field, picks } = setup(availability);
    fireEvent.click(button, { detail: 1 });

    const menu = within(form).queryByRole("menu");
    expect(menu).not.toBeNull();
    const connectBtn = within(form).queryByRole("button", { name: "Connect an agent" });
    expect(connectBtn).not.toBeNull();
    expect(form.textContent).toContain(stateText);
    expect(menu?.contains(connectBtn)).toBe(false);

    const briefing = within(form).queryByRole("menuitem", { name: /Morning briefing/ });
    const meeting = within(form).queryByRole("menuitem", {
      name: /A reminder 5 min before a meeting/,
    });
    expect(briefing?.getAttribute("aria-disabled")).toBe("true");
    expect(meeting?.getAttribute("aria-disabled")).toBe("true");
    expect(briefing?.hasAttribute("disabled")).toBe(false);
    expect(briefing?.textContent).toContain(needText);
    expect(meeting?.textContent).toContain(needText);

    briefing?.focus();
    expect(document.activeElement).toBe(briefing);
    if (briefing) fireEvent.click(briefing, { detail: 1 });
    expect(picks).toEqual([]);
    expect(button.getAttribute("aria-expanded")).toBe("true");

    if (connectBtn) fireEvent.click(connectBtn, { detail: 1 });
    expect(picks).toEqual([{ kind: "connect" }]);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).not.toBe(field);
  });

  it("starts the Focus at once on a length pick, with no goal step", () => {
    const { form, button, field, picks } = setup("none");
    fireEvent.click(button, { detail: 1 });
    const focusRow = within(form).queryByRole("menuitem", { name: /Focus together/ });
    if (focusRow) fireEvent.click(focusRow, { detail: 1 });
    const focus25 = within(form).queryByRole("menuitem", { name: "Focus 25 min" });
    expect(focus25).not.toBeNull();
    if (focus25) fireEvent.click(focus25, { detail: 1 });

    expect(picks).toEqual([{ kind: "focus", choice: "focus_25" }]);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(form.querySelector(".yui-things-pop__goal-input")).toBeNull();
    expect(document.activeElement).toBe(field);
  });

  it("walks Focus together through length and goal steps, Back restores focus to its origin, and reopening starts at the list", () => {
    const { form, button, field, picks } = setup("none");
    const formSubmit = vi.fn((e: Event) => e.preventDefault());
    form.addEventListener("submit", formSubmit);

    fireEvent.click(button, { detail: 1 });
    const focusRow = within(form).queryByRole("menuitem", { name: /Focus together/ });
    expect(focusRow).not.toBeNull();
    if (focusRow) fireEvent.click(focusRow, { detail: 1 });

    const focus25 = within(form).queryByRole("menuitem", { name: "Focus 25 min" });
    const focus50 = within(form).queryByRole("menuitem", { name: "Focus 50 min" });
    const backFromLength = within(form).queryByRole("menuitem", { name: "Back" });
    expect(focus25).not.toBeNull();
    expect(focus50).not.toBeNull();
    expect(backFromLength).not.toBeNull();
    expect(document.activeElement).toBe(focus25);

    if (backFromLength) fireEvent.click(backFromLength, { detail: 1 });
    expect(document.activeElement).toBe(
      within(form).queryByRole("menuitem", { name: /Focus together/ }),
    );

    const focusRowAgain = within(form).queryByRole("menuitem", { name: /Focus together/ });
    if (focusRowAgain) fireEvent.click(focusRowAgain, { detail: 1 });
    const focus50Again = within(form).queryByRole("menuitem", { name: "Focus 50 min" });
    if (focus50Again) fireEvent.click(focus50Again, { detail: 1 });

    expect(within(form).queryByRole("menu")).toBeNull();
    const group = within(form).queryByRole("group", { name: "Focus together" });
    expect(group).not.toBeNull();
    const goalInput = within(form).queryByRole("textbox", { name: "What are you working on?" });
    expect(goalInput).not.toBeNull();
    expect(goalInput?.getAttribute("maxlength")).toBe("120");
    expect(document.activeElement).toBe(goalInput);

    const backFromGoal = within(form).queryByRole("button", { name: "Back" });
    expect(backFromGoal).not.toBeNull();
    if (backFromGoal) fireEvent.click(backFromGoal, { detail: 1 });
    expect(document.activeElement).toBe(
      within(form).queryByRole("menuitem", { name: "Focus 50 min" }),
    );

    const focus25Again = within(form).queryByRole("menuitem", { name: "Focus 25 min" });
    if (focus25Again) fireEvent.click(focus25Again, { detail: 1 });
    const goalInput2 = within(form).queryByRole("textbox", { name: "What are you working on?" });
    if (goalInput2) {
      fireEvent.change(goalInput2, { target: { value: "  Finish spec  " } });
      fireEvent.keyDown(goalInput2, { key: "Enter" });
    }

    expect(picks).toEqual([{ kind: "focus", choice: "focus_25", goal: "Finish spec" }]);
    expect(formSubmit).not.toHaveBeenCalled();
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(field);

    fireEvent.click(button, { detail: 1 });
    expect(within(form).queryByRole("menuitem", { name: /Focus together/ })).not.toBeNull();
    expect(within(form).queryByRole("textbox", { name: "What are you working on?" })).toBeNull();
  });

  it("omits goal when the field is empty or whitespace-only on Start", () => {
    const { form, button, field, picks } = setup("agent");
    fireEvent.click(button, { detail: 1 });
    const focusRow = within(form).queryByRole("menuitem", { name: /Focus together/ });
    if (focusRow) fireEvent.click(focusRow, { detail: 1 });
    const focus50 = within(form).queryByRole("menuitem", { name: "Focus 50 min" });
    expect(focus50).not.toBeNull();
    if (focus50) fireEvent.click(focus50, { detail: 1 });

    const goalInput = within(form).queryByRole("textbox", { name: "What are you working on?" });
    expect(goalInput).not.toBeNull();
    if (goalInput) fireEvent.change(goalInput, { target: { value: "   " } });
    const startBtn = within(form).queryByRole("button", { name: "Start, 50 min" });
    expect(startBtn).not.toBeNull();
    if (startBtn) fireEvent.click(startBtn, { detail: 1 });

    expect(picks).toEqual([{ kind: "focus", choice: "focus_50" }]);
    expect("goal" in (picks[0] ?? {})).toBe(false);
    expect(document.activeElement).toBe(field);
  });

  it.each([
    ["isComposing", { isComposing: true }],
    ["keyCode 229", { keyCode: 229 }],
  ])("ignores Enter and Escape in the goal field during IME composition (%s)", (_label, init) => {
    const { form, button, picks } = setup("agent");
    fireEvent.click(button, { detail: 1 });
    const focusRow = within(form).queryByRole("menuitem", { name: /Focus together/ });
    if (focusRow) fireEvent.click(focusRow, { detail: 1 });
    const focus25 = within(form).queryByRole("menuitem", { name: "Focus 25 min" });
    expect(focus25).not.toBeNull();
    if (focus25) fireEvent.click(focus25, { detail: 1 });

    const goalInput = within(form).queryByRole("textbox", { name: "What are you working on?" });
    expect(goalInput).not.toBeNull();
    if (goalInput) {
      fireEvent.change(goalInput, { target: { value: "한국어" } });
      fireEvent.keyDown(goalInput, { key: "Enter", ...init });
      fireEvent.keyDown(goalInput, { key: "Escape", ...init });
    }

    expect(picks).toEqual([]);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(goalInput);
  });

  it("wraps ArrowDown, ArrowUp, Home, and End across menu items and picks by click", () => {
    const { form, button, picks } = setup("agent");
    fireEvent.click(button, { detail: 0 });

    const rows = within(form).queryAllByRole("menuitem");
    expect(rows).toHaveLength(3);
    const [focusRow, briefingRow, meetingRow] = rows;
    expect(document.activeElement).toBe(focusRow);

    if (focusRow) fireEvent.keyDown(focusRow, { key: "ArrowUp" });
    expect(document.activeElement).toBe(meetingRow);

    if (meetingRow) fireEvent.keyDown(meetingRow, { key: "ArrowDown" });
    expect(document.activeElement).toBe(focusRow);

    if (focusRow) fireEvent.keyDown(focusRow, { key: "End" });
    expect(document.activeElement).toBe(meetingRow);

    if (meetingRow) fireEvent.keyDown(meetingRow, { key: "Home" });
    expect(document.activeElement).toBe(focusRow);

    if (focusRow) fireEvent.keyDown(focusRow, { key: "ArrowDown" });
    expect(document.activeElement).toBe(briefingRow);

    if (briefingRow) fireEvent.click(briefingRow);
    expect(picks).toEqual([{ kind: "request", text: "Set up a morning briefing for me." }]);
    expect(button.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(button, { detail: 0 });
    const rows2 = within(form).queryAllByRole("menuitem");
    if (rows2[0]) fireEvent.click(rows2[0]);
    const lengthRows = within(form).queryAllByRole("menuitem");
    expect(lengthRows.map((r) => r.textContent)).toEqual(["Back", "Focus 25 min", "Focus 50 min"]);
    expect(document.activeElement).toBe(lengthRows[1]);

    if (lengthRows[1]) fireEvent.keyDown(lengthRows[1], { key: "ArrowDown" });
    expect(document.activeElement).toBe(lengthRows[2]);
    if (lengthRows[2]) fireEvent.keyDown(lengthRows[2], { key: "ArrowDown" });
    expect(document.activeElement).toBe(lengthRows[0]);
  });

  it("keeps the popover open when focus moves to the banner link and closes when focus leaves", () => {
    const { form, button, field } = setup("plain");
    fireEvent.click(button, { detail: 1 });

    const focusRow = within(form).queryByRole("menuitem", { name: /Focus together/ });
    const connectBtn = within(form).queryByRole("button", { name: "Connect an agent" });
    expect(focusRow).not.toBeNull();
    expect(connectBtn).not.toBeNull();

    if (focusRow && connectBtn) {
      fireEvent.focusOut(focusRow, { relatedTarget: connectBtn });
      connectBtn.focus();
    }
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(connectBtn);

    if (connectBtn) {
      fireEvent.focusOut(connectBtn, { relatedTarget: field });
      field.focus();
    }
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it.each([
    "list",
    "length",
    "goal",
  ] as const)("closes from the %s step on Escape, returns focus to the button, and blocks Escape from reaching the input", (step) => {
    const { form, button, field } = setup("agent");
    const fieldKey = vi.fn();
    const formKey = vi.fn();
    field.addEventListener("keydown", fieldKey);
    form.addEventListener("keydown", formKey);

    fireEvent.click(button, { detail: 1 });
    if (step === "length" || step === "goal") {
      const focusRow = within(form).queryByRole("menuitem", { name: /Focus together/ });
      if (focusRow) fireEvent.click(focusRow, { detail: 1 });
    }
    if (step === "goal") {
      const focus25 = within(form).queryByRole("menuitem", { name: "Focus 25 min" });
      if (focus25) fireEvent.click(focus25, { detail: 1 });
    }

    const target = document.activeElement ?? form;
    const ev = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    act(() => {
      target.dispatchEvent(ev);
    });

    const controlsId = button.getAttribute("aria-controls");
    const pop = controlsId ? document.getElementById(controlsId) : null;
    expect(ev.defaultPrevented).toBe(true);
    expect(fieldKey).not.toHaveBeenCalled();
    expect(formKey).not.toHaveBeenCalled();
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(pop?.classList.contains("is-instant")).toBe(true);
    expect(document.activeElement).toBe(button);
  });

  it("keeps the list open when a press on its button blurs a row with no related target, then closes on the click", () => {
    const { form, button } = setup("agent");
    fireEvent.click(button, { detail: 1 });
    const row = within(form).queryByRole("menuitem", { name: /Focus together/ });
    expect(row).not.toBeNull();

    fireEvent.pointerDown(button);
    if (row) fireEvent.focusOut(row, { relatedTarget: null });
    expect(button.getAttribute("aria-expanded")).toBe("true");
    fireEvent.pointerUp(window);
    fireEvent.click(button, { detail: 1 });
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("closes with pointer motion on a press outside without moving focus, and stays open on a press inside", () => {
    const { form, button, field } = setup("agent");
    const outside = document.createElement("div");
    document.body.append(outside);

    fireEvent.click(button, { detail: 1 });
    const controlsId = button.getAttribute("aria-controls");
    const pop = controlsId ? document.getElementById(controlsId) : null;
    expect(pop?.classList.contains("is-open")).toBe(true);
    const focusRow = within(form).queryByRole("menuitem", { name: /Focus together/ });
    expect(document.activeElement).toBe(focusRow);

    if (pop) fireEvent.pointerDown(pop);
    expect(pop?.classList.contains("is-open")).toBe(true);
    fireEvent.pointerUp(window);

    fireEvent.pointerDown(outside);
    expect(pop?.classList.contains("is-open")).toBe(false);
    expect(pop?.classList.contains("is-instant")).toBe(false);
    expect(document.activeElement).not.toBe(field);
    expect(document.activeElement).not.toBe(button);

    fireEvent.click(button, { detail: 1 });
    expect(pop?.classList.contains("is-open")).toBe(true);
    fireEvent.pointerDown(button);
    const rowAgain = within(form).queryByRole("menuitem", { name: /Focus together/ });
    if (rowAgain) fireEvent.focusOut(rowAgain, { relatedTarget: button });
    fireEvent.pointerUp(window);
    fireEvent.click(button, { detail: 1 });
    expect(pop?.classList.contains("is-open")).toBe(false);
  });

  it("closes on window blur, turn start, and command list open, and stays closed while busy", () => {
    const { button, popover, openLog, setBusy, openCommandList, triggerWindowBlur } =
      setup("agent");

    fireEvent.click(button, { detail: 1 });
    expect(button.getAttribute("aria-expanded")).toBe("true");
    act(() => triggerWindowBlur());
    expect(button.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(button, { detail: 1 });
    expect(button.getAttribute("aria-expanded")).toBe("true");
    act(() => openCommandList());
    expect(button.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(button, { detail: 1 });
    expect(button.getAttribute("aria-expanded")).toBe("true");
    act(() => setBusy(true));
    expect(button.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(button, { detail: 1 });
    act(() => popover.open());
    expect(button.getAttribute("aria-expanded")).toBe("false");

    act(() => setBusy(false));
    fireEvent.click(button, { detail: 1 });
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(openLog).toEqual([true, false, true, false, true, false, true]);
  });

  it("closes when the surfaces report its input closed", () => {
    const { button, popover, openLog, triggerInputClose } = setup("agent");
    act(() => popover.open());
    expect(button.getAttribute("aria-expanded")).toBe("true");

    act(() => triggerInputClose());

    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(openLog).toEqual([true, false]);
  });

  it("cleans up the window blur listener on dispose even when onWindowBlur resolves after dispose", async () => {
    const fake = createFakeHost();
    const unlisten = vi.fn();
    let resolveBlur: ((fn: () => void) => void) | undefined;
    let popover: ThingsPopover | undefined;
    act(() => {
      popover = createThingsPopover({
        host: fake.host,
        onPick: () => {},
        onWindowBlur() {
          return new Promise<() => void>((resolve) => {
            resolveBlur = resolve;
          });
        },
      });
    });
    expect(popover).not.toBeUndefined();
    if (!popover) return;
    act(() => popover?.open());
    expect(fake.openLog).toEqual([true]);

    act(() => popover?.dispose());
    expect(fake.openLog).toEqual([true, false]);
    expect(fake.form.querySelector(".yui-things-pop")).toBeNull();

    resolveBlur?.(unlisten);
    await Promise.resolve();
    expect(unlisten).toHaveBeenCalledTimes(1);
  });
});
