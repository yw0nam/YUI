// @vitest-environment jsdom
/** motion-page.test.tsx — the Motion page's gain preview: when it ends and what it logs. */

import { fireEvent, within } from "@testing-library/react";
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { Logger } from "../../../../logger";
import { createLipsyncSettings } from "../../../../settings/avatar/lipsync-settings";
import { createFlagSettings } from "../../../../settings/persisted-store";
import { setLocale } from "../../../../ui/i18n";
import { renderPage } from "../test-helpers";
import { createMotionPage } from "./motion-page";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pages: { unmount(): void }[] = [];

afterEach(() => {
  act(() => {
    for (const page of pages.splice(0)) page.unmount();
  });
  document.body.innerHTML = "";
});

function build(windows = false) {
  setLocale("en");
  const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } satisfies Logger;
  const onPreviewEnd = vi.fn();
  const page = renderPage(
    createMotionPage({
      windows,
      idleThrottleSettings: createFlagSettings(true),
      stepAsidePresentationsSettings: createFlagSettings(true),
      lipsync: createLipsyncSettings({ storage: { load: () => null, save: () => {} } }),
      onPreview: vi.fn(),
      onPreviewEnd,
      log,
    }),
  );
  pages.push(page);
  const slider = within(page.el).getByRole("slider");
  act(() => slider.focus());
  return { log, onPreviewEnd, slider, el: page.el };
}

it("shows the presentation row only on Windows", () => {
  expect(
    within(build(true).el).queryByRole("switch", { name: "Step aside in presentations" }),
  ).not.toBeNull();
  expect(
    within(build(false).el).queryByRole("switch", { name: "Step aside in presentations" }),
  ).toBeNull();
});

it("keeps a keyboard preview running until blur, which ends it and logs the gain", () => {
  const { log, onPreviewEnd, slider } = build();

  fireEvent.keyDown(slider, { key: "ArrowRight" });
  expect(onPreviewEnd).not.toHaveBeenCalled();
  expect(log.info).not.toHaveBeenCalled();

  act(() => slider.blur());
  expect(onPreviewEnd).toHaveBeenCalledOnce();
  expect(log.info).toHaveBeenCalledWith("mouth_gain_change", { gain: 2.1 });
});

it("keeps a preview from a change of the slider's input running until blur", () => {
  const { onPreviewEnd, slider } = build();

  fireEvent.change(slider, { target: { value: "3" } });
  expect(onPreviewEnd).not.toHaveBeenCalled();

  act(() => slider.blur());
  expect(onPreviewEnd).toHaveBeenCalledOnce();
});
