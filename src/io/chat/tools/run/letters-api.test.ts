import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createLettersStore,
  type LettersStorage,
} from "../../../../settings/letters/letters-store";
import { createLettersApi } from "./letters-api";
import { runNamespace } from "./namespace-test-run";

const run = (letters: ReturnType<typeof createLettersStore>, code: string) =>
  runNamespace("letters", createLettersApi(letters).methods, code);

afterEach(() => {
  vi.useRealTimers();
});

describe("yui.letters", () => {
  it("answers the id of a written letter, lists it with its times, and moves it to the past on close", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 29, 9, 5) });
    const letters = createLettersStore();

    const written = await run(
      letters,
      'return [await yui.letters.write({ text: "a walk\\nin the rain" }), await yui.letters.list()]',
    );
    const [letter] = letters.open();
    letters.markRead(letter!.id, letter!.written_at, new Date(2026, 11, 30, 18, 0).getTime());
    const read = await run(
      letters,
      `return [await yui.letters.list(), await yui.letters.close("${letter!.id}"), await yui.letters.list()]`,
    );

    expect([written, read]).toMatchObject([
      {
        result: [
          `ok: ${letter!.id}`,
          `${letter!.id} | written 2026-12-29 09:05 | unread | a walk in the rain\npast letters: 0`,
        ],
      },
      {
        result: [
          `${letter!.id} | written 2026-12-29 09:05 | read 2026-12-30 18:00 | a walk in the rain\npast letters: 0`,
          "ok",
          "past letters: 1",
        ],
      },
    ]);
  });

  it.each([
    [
      "a fourth open letter",
      'for (const text of ["a", "b", "c"]) await yui.letters.write({ text }); return await yui.letters.write({ text: "d" })',
      "error: three letters are open; rewrite or close one",
    ],
    [
      "a rewrite of an unknown id",
      'return await yui.letters.write({ id: "no", text: "a" })',
      "error: no open letter has this id",
    ],
    [
      "a close of an unknown id",
      'return await yui.letters.close("no")',
      "error: no open letter has this id",
    ],
    [
      "801 characters",
      'return await yui.letters.write({ text: "a".repeat(801) })',
      "error: text is longer than 800 characters",
    ],
    ["blank text", 'return await yui.letters.write({ text: " " })', "error: a letter needs text"],
  ])("answers an error for %s", async (_case, code, error) => {
    expect(await run(createLettersStore(), code)).toMatchObject({ result: error });
  });

  it("answers an error for a failed save and lists what it listed before", async () => {
    const storage: LettersStorage = {
      load: () => null,
      save: () => {
        throw new Error("quota");
      },
    };

    const result = await run(
      createLettersStore({ storage }),
      'const before = await yui.letters.list(); return [await yui.letters.write({ text: "a" }), before, await yui.letters.list()]',
    );

    expect(result).toMatchObject({
      result: ["error: the letter could not be saved", "past letters: 0", "past letters: 0"],
    });
  });

  it("answers an error for a close that was not saved", async () => {
    let value: unknown = null;
    let failing = false;
    const store = createLettersStore({
      storage: {
        load: () => value as ReturnType<LettersStorage["load"]>,
        save: (state) => {
          if (failing) throw new Error("quota");
          value = JSON.parse(JSON.stringify(state));
        },
      },
    });
    const letter = store.write({ text: "a walk" }, 1000) as { id: string };
    failing = true;

    const result = await run(store, `return await yui.letters.close(${JSON.stringify(letter.id)})`);

    expect(result).toMatchObject({ result: "error: the letter could not be saved" });
  });
});
