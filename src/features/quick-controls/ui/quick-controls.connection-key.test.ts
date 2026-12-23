// @vitest-environment jsdom
/**
 * quick-controls.connection-key.test.ts — a request to focus the chat key lands on the key field
 * under "Set it by hand", and the key row says whether the connection needs a key.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "../../../ui/i18n";
import { createQuickControls } from "./quick-controls";
import { defaultQcArgs } from "./test-helpers";

const settle = () => new Promise<void>((r) => setTimeout(r, 0));
const models = () => new Response(JSON.stringify({ data: [{ id: "m" }] }), { status: 200 });

describe("createQuickControls — the chat key", () => {
  let mount: HTMLElement;

  beforeEach(() => {
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    try {
      globalThis.localStorage?.clear();
    } catch {
      /* Ignore environments without localStorage */
    }
    setLocale("en");
    mount = document.createElement("div");
    document.body.appendChild(mount);
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  function build(opts: { url: string; key?: string }) {
    const args = defaultQcArgs(mount);
    args.endpointsSettings.set({ chat_base_url: opts.url });
    if (opts.key) args.chatKeySettings.setApiKey(opts.key);
    const qc = createQuickControls({ ...args, getFetch: async () => async () => models() });
    const hand = () => qc.el.querySelector<HTMLDetailsElement>("details.yui-conn-hand")!;
    return { qc, hand };
  }

  it.each([
    ["a custom server", { url: "http://localhost:8643/v1" }],
    ["no server", { url: "" }],
  ] as const)("with %s, the request opens Set it by hand and focuses its chat key", async (_, opts) => {
    const { qc, hand } = build(opts);
    qc.open({ page: "character" });

    qc.open({ page: "connection", focus: "chat_key" });
    await settle();

    expect(hand().open).toBe(true);
    expect(document.activeElement?.id).toBe("yui-chatkey-input");
    expect(document.activeElement?.closest("[hidden]")).toBeNull();

    qc.dispose();
  });

  it.each([
    ["a WebSocket backend", "websocket", "No key saved. The backend needs a key on WebSocket"],
    [
      "a Chat Completions server",
      "chat_completions",
      "No key saved. Leave empty if none is needed",
    ],
  ] as const)("with %s and no key saved, the key row says whether a key is needed", (_, api, line) => {
    const args = defaultQcArgs(mount);
    args.endpointsSettings.set({ chat_api: api, chat_base_url: "http://localhost:8643/v1" });
    const qc = createQuickControls({ ...args, getFetch: async () => async () => models() });
    qc.open({ page: "connection" });

    const row = qc.el.querySelector<HTMLElement>('[data-key-prefix="chatkey"]')!;
    expect(row.querySelector(".yui-row__sub")?.textContent).toBe(line);

    qc.dispose();
  });
});
