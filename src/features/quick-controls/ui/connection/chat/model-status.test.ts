import { beforeEach, describe, expect, it } from "vitest";
import type { ModelListResult } from "../../../../../io/http/reader";
import { setLocale } from "../../../../../ui/i18n";
import { type ModelStatusPhase, modelNote, serverStatusView } from "./model-status";

const answered = (result: ModelListResult): ModelStatusPhase => ({ phase: "done", result });
const LISTED = answered({ kind: "ok", ids: ["a", "b:variant", "c"] });

beforeEach(() => setLocale("en"));

describe("serverStatusView", () => {
  it.each<[string, ModelStatusPhase | null, string, string[], string | undefined]>([
    ["nothing read", null, "api.test", [], undefined],
    ["reading", { phase: "reading" }, "Connecting…", ["is-waiting", "is-busy"], undefined],
    ["a list", LISTED, "Connected · api.test · a", ["is-ready"], undefined],
    ["no list", answered({ kind: "no_list" }), "Connected · api.test · a", ["is-ready"], undefined],
    [
      "a list it cannot read",
      answered({ kind: "malformed" }),
      "Connected · api.test · a",
      ["is-ready"],
      undefined,
    ],
    [
      "no answer",
      answered({ kind: "unreachable" }),
      "Could not reach api.test",
      ["is-failed"],
      "Reconnect",
    ],
    [
      "no answer in time",
      answered({ kind: "timeout" }),
      "api.test did not answer in time",
      ["is-failed"],
      "Reconnect",
    ],
    [
      "a refused key",
      answered({ kind: "refused" }),
      "The server refused the key",
      ["is-failed"],
      undefined,
    ],
    [
      "an error",
      answered({ kind: "http", status: 500 }),
      "The server returned an error (500)",
      ["is-failed"],
      undefined,
    ],
  ])("maps %s", (_, phase, text, dot, action) => {
    const view = serverStatusView(phase, { host: "api.test", model: "a" });

    expect([view.text, [...view.dot], view.action]).toEqual([text, dot, action]);
  });
});

describe("modelNote", () => {
  it.each<[string, ModelStatusPhase | null, string, string | null]>([
    ["nothing read", null, "a", null],
    ["a listed model", LISTED, "a", null],
    ["a listed model named without its tag", LISTED, "b", null],
    ["a model in another case", LISTED, "A", "Not in this server's list"],
    ["a model the server does not list", LISTED, "zz", "Not in this server's list"],
    ["no model", LISTED, "", "Pick one of the server's 3 models"],
    ["a server without a list", answered({ kind: "no_list" }), "a", "No model list at this URL"],
    [
      "a list it cannot read",
      answered({ kind: "malformed" }),
      "a",
      "The server returned an invalid model list",
    ],
    ["a server that is away", answered({ kind: "unreachable" }), "a", null],
  ])("on %s", (_, phase, model, note) => {
    expect(modelNote(phase, model)).toBe(note);
  });
});
