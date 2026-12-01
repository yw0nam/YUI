/**
 * skill-commands.test.ts — the Skill commands the `/` list offers, read from the MCP host snapshot.
 */

import { describe, expect, it } from "vitest";
import type { PluginHostPlugin, PluginHostSnapshot } from "./mcp-host";
import { skillCommands } from "./skill-commands";

const PLUGIN = (over: Partial<PluginHostPlugin>): PluginHostPlugin => ({
  id: "p1",
  version: null,
  description: null,
  source: "local",
  path: "/plugins/p1",
  enabled: true,
  consented: true,
  error: null,
  servers: [],
  tools: [],
  skills: [],
  hidden: [],
  ...over,
});

const SNAPSHOT: PluginHostSnapshot = {
  revision: 1,
  plugins: [
    PLUGIN({
      id: "obsidian-notes",
      skills: [
        { name: "daily", description: "Summarize today's daily note", argumentHint: "[date]" },
      ],
    }),
    PLUGIN({
      id: "herdr",
      skills: [
        { name: "daily", description: "Herdr's own daily", hidden: true },
        { name: "setup", description: "Only the agent runs this", userInvocable: false },
        { name: "a:b", description: "A name with a colon" },
        { name: "a/b", description: "A name with a slash" },
      ],
    }),
    PLUGIN({
      id: "off",
      enabled: false,
      skills: [{ name: "daily", description: "Off" }],
    }),
  ],
};

const host = { skill: async (name: string, pluginId?: string) => `${pluginId ?? "-"}/${name}` };

describe("skillCommands", () => {
  it("offers the built-in add-plugin skill, then each user-invocable skill of an enabled plugin, same-named ones of two plugins both", () => {
    const rows = skillCommands(SNAPSHOT, host).map(({ name, description, hint }) => ({
      name,
      description,
      hint,
    }));

    expect(rows).toEqual([
      {
        name: "add-plugin",
        description:
          "Add a new capability to YUI: attach an MCP server or write a small one. Use when the user wants the character to do something no listed tool can.",
        hint: "what to add",
      },
      {
        name: "obsidian-notes:daily",
        description: "Summarize today's daily note",
        hint: "[date]",
      },
      { name: "herdr:daily", description: "Herdr's own daily", hint: "" },
    ]);
  });

  it("reads a plugin skill from its own plugin, and the built-in by its name alone", async () => {
    const bodies = await Promise.all(
      skillCommands(SNAPSHOT, host).map((command) => command.read()),
    );

    expect(bodies).toEqual(["-/add-plugin", "obsidian-notes/daily", "herdr/daily"]);
  });
});
