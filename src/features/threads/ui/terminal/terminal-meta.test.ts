// @vitest-environment jsdom
/** terminal-meta.test.ts — a user's terminal mark draws the term icon. */

import { expect, it } from "vitest";
import type { Terminal } from "../../../../contract";
import { setLocale } from "../../../../ui/i18n";
import { ownerLine } from "./terminal-meta";

it("draws the term icon as the mark for a user's terminal", () => {
  setLocale("en");
  const terminal = {
    id: "t1",
    owner: { kind: "user" },
    title: "~/work",
    openedAt: 1,
    exitCode: null,
    access: null,
    lastCommand: null,
  } as Terminal;
  const line = ownerLine(terminal, () => {
    throw new Error("unused");
  });
  const icon = line
    .querySelector(".yui-threads-source__mark [data-icon]")
    ?.getAttribute("data-icon");

  expect(icon ?? null).toBe("term");
});
