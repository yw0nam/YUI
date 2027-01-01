// @vitest-environment jsdom
/** decision-check.test.ts — a key check's answer is kept only while the key and address it checked are current. */

import { beforeEach, describe, expect, it } from "vitest";
import type { DecisionProvider } from "../../settings/noticing/decision-key-settings";
import { createSettingsStores } from "../../settings/settings-stores";
import { createDecisionCheck } from "./decision-check";

const ACCEPTED = {
  answers: { check: { type: "noul", noul: 0.99 } },
};
const ADDRESS = "https://ws-example.ap-southeast-1.maas.aliyuncs.com";
const OTHER_ADDRESS = "https://ws-other.ap-southeast-1.maas.aliyuncs.com";

type Stores = ReturnType<typeof createSettingsStores>;

function deferredFetch() {
  let reply!: (response: Response) => void;
  let markStarted!: () => void;
  const ready = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const fetchImpl = (() =>
    new Promise<Response>((resolve) => {
      reply = resolve;
      markStarted();
    })) as typeof globalThis.fetch;
  return { fetchImpl, ready, reply: (response: Response) => reply(response) };
}

beforeEach(() => localStorage.clear());

describe("createDecisionCheck", () => {
  const changed: [string, DecisionProvider, (stores: Stores) => void, (stores: Stores) => void][] =
    [
      [
        "key",
        "google",
        (stores) => stores.noticingSettings.setKey("google", "made-up-key"),
        (stores) => stores.noticingSettings.setKey("google", "another-made-up-key"),
      ],
      [
        "address",
        "alibaba",
        (stores) => {
          stores.noticingSettings.setProvider("alibaba");
          stores.noticingSettings.setAddress("alibaba", ADDRESS);
          stores.noticingSettings.setKey("alibaba", "made-up-key");
        },
        (stores) => stores.noticingSettings.setAddress("alibaba", OTHER_ADDRESS),
      ],
    ];

  it.each(
    changed,
  )("drops the answer after the %s changed in another window", async (_name, provider, prepare, change) => {
    const stores = createSettingsStores();
    prepare(stores);
    stores.decisionHealthSettings.set({ kind: "unreachable" });
    const { fetchImpl, ready, reply } = deferredFetch();
    const check = createDecisionCheck({
      settings: stores.noticingSettings,
      keys: stores.decisionKeySettings,
      health: stores.decisionHealthSettings,
      timeoutMs: () => 8_000,
      getFetch: async () => fetchImpl,
    });

    const running = check.check(provider);
    await ready;
    change(createSettingsStores());
    reply(Response.json(ACCEPTED));
    await running;

    expect(stores.noticingSettings.get().accepted[provider]).toBe(false);
    expect(stores.decisionHealthSettings.get()).toEqual({ kind: "unreachable" });
  });
});
