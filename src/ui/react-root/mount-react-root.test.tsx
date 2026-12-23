// @vitest-environment jsdom
import { act, fireEvent, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Logger } from "../../logger";
import { setLocale } from "../i18n";
import { mountReactRoot } from "./mount-react-root";

const { log } = vi.hoisted(() => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } as Logger,
}));
vi.mock("../../logger", () => ({ createLogger: () => log }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: { unmount(): void }[] = [];

beforeEach(() => {
  setLocale("en");
});

afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
});

function scene(): HTMLElement {
  document.body.innerHTML = '<div id="root"></div><p id="outside">kept</p>';
  return document.querySelector<HTMLElement>("#root")!;
}

function Boom(): never {
  throw new Error("boom");
}

it("a render error shows the titled fallback, keeps the outside DOM, and logs", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const el = scene();

  roots.push(
    mountReactRoot(el, <Boom />, {
      name: "x",
      title: "root_fallback.settings_title",
      head: <span>head</span>,
    }),
  );

  expect(
    Array.from(el.querySelectorAll("span, p, button")).map((node) => node.textContent),
  ).toEqual([
    "head",
    "Could not load settings",
    "Reload the window. If this comes back, copy the error to report it.",
    "Reload window",
    "Copy error",
  ]);
  expect(document.querySelector("#outside")?.textContent).toBe("kept");
  expect(log.error).toHaveBeenCalledTimes(1);
  expect(log.error).toHaveBeenCalledWith("render_failed", {
    root: "x",
    error: "Error: boom",
    componentStack: expect.stringContaining("Boom"),
  });
});

it("a root without a fallback title shows nothing and still logs", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const el = scene();

  roots.push(mountReactRoot(el, <Boom />, { name: "y" }));

  expect(el.innerHTML).toBe("");
  expect(log.error).toHaveBeenCalledTimes(1);
  expect(log.error).toHaveBeenCalledWith("render_failed", expect.objectContaining({ root: "y" }));
});

it("Copy error copies the error and reads Copied", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const el = scene();
  roots.push(mountReactRoot(el, <Boom />, { name: "z", title: "root_fallback.settings_title" }));
  const copy = within(el).getByRole<HTMLButtonElement>("button", { name: "Copy error" });
  const reload = within(el).getByRole<HTMLButtonElement>("button", { name: "Reload window" });
  expect([reload.dataset.variant, copy.dataset.variant]).toEqual(["soft", "link"]);

  await act(async () => {
    fireEvent.click(copy);
  });

  expect(writeText).toHaveBeenCalledTimes(1);
  expect(writeText.mock.calls[0][0].split("\n")[0]).toBe("Error: boom");
  expect(copy.textContent).toBe("Copied");
});
