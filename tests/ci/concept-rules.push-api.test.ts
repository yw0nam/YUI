// rule-test: a chat API compared with "push" goes through isPushApi; the rule is met by fixing the code, never by loosening this test (scripts/ci/rule-tests.sh).

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

interface ConceptRule {
  id: string;
  patterns: Array<{ regex: string }>;
}

const rules: ConceptRule[] = JSON.parse(readFileSync("scripts/ci/concept-rules.json", "utf8"));
const pushApi = rules.find((rule) => rule.id === "push-api")!;

/** Every substring the rule's patterns match in a whole source text, the way the checker reads it. */
const matches = (source: string): string[] =>
  pushApi.patterns.flatMap(({ regex }) =>
    [...source.matchAll(new RegExp(regex, "g"))].map((match) => match[0]),
  );

describe("push-api concept rule", () => {
  it("matches a chat API compared with push in either operand order", () => {
    expect(matches('if (endpoints.chat_api !== "push") return null;')).toEqual([
      'chat_api !== "push"',
    ]);
    expect(matches('const on = "push" !== chat.api;')).toEqual(['"push" !== chat.api']);
  });

  it.each([
    ['other.api === "push"', "another concept's api field"],
    ['if (action === "push") return;', "an action name"],
    ["const line = 'api === \"push\"';", "quoted code"],
  ])("does not match %s (%s)", (source) => {
    expect(matches(source)).toEqual([]);
  });
});
