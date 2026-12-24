// Cases: a turn stopped while its images save, and turn order while an earlier turn's images save.
import type { SavedMedia } from "openclaw/plugin-sdk/media-store";
import { saveMediaBuffer } from "openclaw/plugin-sdk/media-store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MINTED, render, SESSION, startYui, turn, turnEnd, until, type Yui } from "./test-support/yui.js";

vi.mock("openclaw/plugin-sdk/media-store", () => ({ saveMediaBuffer: vi.fn() }));

const PNG_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const pending: ((saved: SavedMedia) => void)[] = [];
const save = vi.mocked(saveMediaBuffer);

beforeEach(() => {
  pending.length = 0;
  save.mockReset();
  save.mockImplementation(() => new Promise((resolve) => pending.push(resolve)));
});

let yui: Yui | undefined;
afterEach(async () => {
  await yui?.close();
  yui = undefined;
});

const saved = (): SavedMedia => ({ id: "m-1", path: "/media/inbound/m-1.png", size: 68, contentType: "image/png" });

describe("turn images and a stopped or later turn", () => {
  it("does not dispatch a turn the client stopped while its images were saving", async () => {
    yui = await startYui();
    const client = await yui.ready();
    await client.send(turn("1", "Look.", [PNG_URL]));
    await until(() => pending.length === 1);
    await client.send({ type: "stop", turn_ids: ["1"] });
    expect(await client.take(1)).toEqual([turnEnd("1")]);
    pending[0](saved());
    await until(() => false, 100);
    expect(yui?.dispatched).toEqual([]);
  });

  it("still speaks for the chat's session after a turn was stopped while its images were saving", async () => {
    yui = await startYui();
    const client = await yui.ready();
    await client.send(turn("1", "Look.", [PNG_URL]));
    await until(() => pending.length === 1);
    await client.send({ type: "stop", turn_ids: ["1"] });
    expect(await client.take(1)).toEqual([turnEnd("1")]);
    pending[0](saved());
    await until(() => false, 100);
    await yui.sendText("Build finished.", SESSION);
    expect(await client.take(2)).toEqual([render(MINTED, ["Build finished."]), turnEnd(MINTED)]);
  });

  it("dispatches a later text turn after an earlier image turn whose images are still saving", async () => {
    yui = await startYui();
    const client = await yui.ready();
    await client.send(turn("1", "First.", [PNG_URL]));
    await until(() => pending.length === 1);
    await client.send(turn("2", "Second."));
    await until(() => false, 100);
    expect(yui?.dispatched).toEqual([]);
    pending[0](saved());
    await until(() => yui?.dispatched.length === 2);
    expect(yui?.dispatched.map((params) => params.ctxPayload.message.body)).toEqual(["First.", "Second."]);
  });
});
