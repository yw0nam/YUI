// @vitest-environment jsdom
/** bubble-display-row.test.tsx — the bubble display row: three modes, the store and the log on a pick. */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { Logger } from "../../../../../logger";
import { createBubbleDisplaySettings } from "../../../../../settings/appearance/bubble-display-settings";
import { BubbleDisplayRow } from "./bubble-display-row";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

it("choosing a Bubble display mode updates the store and logs bubble_display_change", () => {
  const store = createBubbleDisplaySettings();
  const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } satisfies Logger;
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(<BubbleDisplayRow store={store} log={log} />));

  const voiceOnly = [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(
    (radio) => radio.textContent === "Voice only",
  );
  if (!voiceOnly) throw new Error("Voice only radio not found");
  act(() => voiceOnly.click());

  expect(store.get().mode).toBe("voice_only");
  expect(log.info).toHaveBeenCalledWith("bubble_display_change", { mode: "voice_only" });
  expect(voiceOnly.getAttribute("aria-checked")).toBe("true");
});
