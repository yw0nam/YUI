// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Toggletip } from "./toggletip";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(cleanup);

const popup = () => document.querySelector<HTMLElement>("[role=dialog]");
/** Lets the popup's focus move and its close settle. */
const settle = () => act(() => new Promise((done) => setTimeout(done, 50)));

async function openTip() {
  const { container } = render(<Toggletip label="About greetings">She greets you once.</Toggletip>);
  const button = container.querySelector("button");
  expect([button?.getAttribute("aria-label"), popup()]).toEqual(["About greetings", null]);
  fireEvent.click(button!);
  await settle();
  return button!;
}

describe("Toggletip", () => {
  it("opens on a click as a dialog that holds focus, named by its label and described by its text", async () => {
    const button = await openTip();

    const tip = popup()!;
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(tip);
    expect(tip.getAttribute("aria-label")).toBe("About greetings");
    expect(document.getElementById(tip.getAttribute("aria-describedby")!)?.textContent).toBe(
      "She greets you once.",
    );
  });

  it("closes on Escape, gives focus back to its button and keeps the key from the window", async () => {
    const button = await openTip();
    const onKey = vi.fn();
    window.addEventListener("keydown", onKey);

    fireEvent.keyDown(popup()!, { key: "Escape" });
    await settle();
    window.removeEventListener("keydown", onKey);

    expect([popup(), document.activeElement, onKey.mock.calls.length]).toEqual([null, button, 0]);
  });

  it("closes on a press outside", async () => {
    await openTip();

    fireEvent.pointerDown(document.body);
    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    await settle();

    expect(popup()).toBeNull();
  });
});
