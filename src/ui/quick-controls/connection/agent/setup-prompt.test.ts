import { describe, expect, it } from "vitest";
import { AGENT_PRESETS } from "../../constants";
import { setupPrompt } from "./setup-prompt";

const agent = (id: string) => AGENT_PRESETS.find((p) => p.id === id)!;

describe("setupPrompt", () => {
  it("names the OpenClaw setup skill's raw file at the app's version tag", () => {
    expect(setupPrompt(agent("openclaw"), { version: "0.7.0" })).toBe(
      "Connect my OpenClaw agent to YUI, the desktop character app I just installed, as its chat backend. Follow the setup skill at https://raw.githubusercontent.com/yw0nam/YUI/v0.7.0/integrations/openclaw/skills/yui-openclaw-setup/SKILL.md, run every check in it, and finish by telling me what to do in YUI.",
    );
  });

  it("names the Hermes setup skill, the port of its address and the key", () => {
    expect(setupPrompt(agent("hermes"), { version: "0.7.0", key: "ab12" })).toBe(
      "Connect my Hermes Agent to YUI, the desktop character app I just installed, as its chat backend. Follow the setup skill at https://raw.githubusercontent.com/yw0nam/YUI/v0.7.0/integrations/hermes/platform/yui/skills/yui-platform-install/SKILL.md, run every check in it, and finish by telling me what to do in YUI. Use port 8646 and this key: ab12.",
    );
  });
});
