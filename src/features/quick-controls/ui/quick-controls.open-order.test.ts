// @vitest-environment jsdom
/**
 * quick-controls.open-order.test.ts — opening the settings panel runs every open-path boundary
 * check once: monitor listing, voice list refresh, and (when opening on Connection) the chat check.
 */

import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQuickControls } from "./quick-controls";
import { defaultQcArgs } from "./test-helpers";

const tick = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

describe("createQuickControls — open boundary checks", () => {
  let mount: HTMLElement;
  let qc: ReturnType<typeof createQuickControls> | undefined;

  beforeEach(() => {
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    mount = document.createElement("div");
    document.body.appendChild(mount);
  });

  afterEach(() => {
    act(() => qc?.dispose());
    qc = undefined;
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it.each([
    false,
    true,
  ])("runs each open-path check once (openOnConnection=%s)", async (openOnConnection) => {
    const args = defaultQcArgs(mount);
    args.endpointsSettings.set({ chat_base_url: "http://localhost:8080/v1" });
    const enabledState = {
      enabled: true,
      allowRequests: false,
      source: { kind: "monitor" as const, index: 0 },
    };
    const listMonitors = vi.fn(async () => []);
    const refreshVoiceList = vi.fn();
    const fetchCalls: string[] = [];
    const fetchImpl: typeof globalThis.fetch = (url) => {
      fetchCalls.push(String(url));
      return Promise.resolve(new Response(JSON.stringify({ data: [] }), { status: 200 }));
    };

    qc = createQuickControls({
      ...args,
      settings: {
        ...args.settings,
        get: () => enabledState,
        current: () => enabledState,
      },
      sourceProvider: {
        listMonitors,
        frontWindowSupported: async () => true,
        screenRecording: async () => "unknown",
      },
      refreshVoiceList,
      getFetch: async () => fetchImpl,
      getChatApiKey: async () => "key-1",
      openOnConnection,
    });

    await tick();
    await tick();

    expect(listMonitors).toHaveBeenCalledTimes(1);
    expect(refreshVoiceList).toHaveBeenCalledTimes(1);
    expect(fetchCalls).toEqual(openOnConnection ? ["http://localhost:8080/v1/models"] : []);
  });
});
