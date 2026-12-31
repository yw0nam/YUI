// rule-test: a chat API compared with "websocket" goes through isWebSocketApi; the rule is met by fixing the code, never by loosening this test (scripts/ci/rule-tests.sh).

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

interface ConceptRule {
  id: string;
  patterns: Array<{ regex: string }>;
}

const rules: ConceptRule[] = JSON.parse(readFileSync("scripts/ci/concept-rules.json", "utf8"));
const webSocketApi = rules.find((rule) => rule.id === "websocket-api")!;

/** Every substring the rule's patterns match in a whole source text, the way the checker reads it. */
const matches = (source: string): string[] =>
  webSocketApi.patterns.flatMap(({ regex }) =>
    [...source.matchAll(new RegExp(regex, "g"))].map((match) => match[0]),
  );

describe("websocket-api concept rule", () => {
  it("matches a chat API compared with websocket in either operand order", () => {
    expect(matches('if (endpoints.chat_api !== "websocket") return null;')).toEqual([
      'chat_api !== "websocket"',
    ]);
    expect(matches('const on = "websocket" !== chat.api;')).toEqual(['"websocket" !== chat.api']);
  });

  it("matches a chat API read through a call or a chained method", () => {
    expect(matches('if (chatApi() === "websocket") return;')).toEqual([
      'chatApi() === "websocket"',
    ]);
    expect(matches('const on = cfg.chat_api?.trim() === "websocket";')).toEqual([
      'chat_api?.trim() === "websocket"',
    ]);
    expect(matches('const on = "websocket" === chatApi();')).toEqual(['"websocket" === chatApi']);
    expect(matches('if (effectiveChatApi(override, bundled) === "websocket") return;')).toEqual([
      'effectiveChatApi(override, bundled) === "websocket"',
    ]);
  });

  it.each([
    ['other.api === "websocket"', "another concept's api field"],
    ['if (action === "websocket") return;', "an action name"],
    ["const line = 'api === \"websocket\"';", "quoted code"],
    ['const on = api.connected && scheme === "websocket";', "a connected api and a scheme"],
    ['const on = "websocket" === scheme || api.ready;', "a scheme beside an api"],
  ])("does not match %s (%s)", (source) => {
    expect(matches(source)).toEqual([]);
  });
});
