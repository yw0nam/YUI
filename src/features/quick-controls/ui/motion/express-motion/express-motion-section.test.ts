import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { MotionRegistry } from "../../../../../contract";
import { agentTriggerableMotionIds } from "../../../../../settings/avatar/motions/motion-catalog";
import en from "../../../../../ui/i18n/en";
import ja from "../../../../../ui/i18n/ja";
import ko from "../../../../../ui/i18n/ko";
import { EXPRESS_MOTION_GROUPS, groupExpressMotions } from "./express-motion-section";

const registry: MotionRegistry = JSON.parse(
  readFileSync(resolve(process.cwd(), "configs/motions.json"), "utf-8"),
);
const vocabulary = agentTriggerableMotionIds(registry);

describe("groupExpressMotions", () => {
  it("orders known ids by the static table, group by group", () => {
    expect(groupExpressMotions(["dance", "happy", "sulk", "idle_lively"])).toEqual([
      { id: "reaction", ids: ["happy", "sulk"] },
      { id: "action", ids: ["idle_lively", "dance"] },
    ]);
  });

  it("collects ids outside the table into the trailing 'other' group", () => {
    expect(groupExpressMotions(["wave", "happy", "shrug"])).toEqual([
      { id: "reaction", ids: ["happy"] },
      { id: "other", ids: ["wave", "shrug"] },
    ]);
  });

  it("omits a group no id in the vocabulary belongs to", () => {
    expect(groupExpressMotions(["dance"]).map((g) => g.id)).toEqual(["action"]);
  });

  it("returns nothing for an empty vocabulary", () => {
    expect(groupExpressMotions([])).toEqual([]);
  });

  it("places every id of the live catalog vocabulary in a table group — none fall through", () => {
    const grouped = groupExpressMotions(vocabulary);
    expect(grouped.map((g) => g.id)).not.toContain("other");
    expect(grouped.flatMap((g) => g.ids).sort()).toEqual([...vocabulary].sort());
  });
});

// t() falls back to the raw key — a group with no name would render its key in the Motion tab.
describe("express motion group names", () => {
  const dicts = [
    ["en", en],
    ["ja", ja],
    ["ko", ko],
  ] as const;

  it.each(dicts)("every group, including the fallback, has a name in %s", (_locale, dict) => {
    const groups = [...EXPRESS_MOTION_GROUPS.map((g) => g.id), "other"];
    const missing = groups
      .map((id) => `express_motion.group.${id}`)
      .filter((key) => !(key in dict));
    expect(missing).toEqual([]);
  });
});
