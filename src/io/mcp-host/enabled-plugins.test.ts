/**
 * enabled-plugins.test.ts — the enabled plugins' tools and skills, read for the per-turn lines.
 */

import { describe, expect, it } from "vitest";
import { findPluginTool, pluginLines } from "./enabled-plugins";
import type { PluginHostPlugin, PluginHostSnapshot, PluginHostTool } from "./mcp-host";

const TOOL = (over: Partial<PluginHostTool> = {}): PluginHostTool => ({
  name: "echo_args",
  server: "p1/s",
  description: null,
  inputSchema: { type: "object" },
  meta: null,
  ...over,
});

const PLUGIN = (over: Partial<PluginHostPlugin> = {}): PluginHostPlugin => ({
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

const SNAPSHOT = (over: Partial<PluginHostSnapshot> = {}): PluginHostSnapshot => ({
  revision: 1,
  plugins: [],
  ...over,
});

describe("pluginLines", () => {
  it("cuts a skill description at 1024 characters", () => {
    const snapshot = SNAPSHOT({
      plugins: [PLUGIN({ skills: [{ name: "long", description: "x".repeat(1500) }] })],
    });

    expect(pluginLines(snapshot).skills[0]?.description).toBe("x".repeat(1024));
  });

  it("prefers the tool's meta summary over its description", () => {
    const snapshot = SNAPSHOT({
      plugins: [
        PLUGIN({
          id: "p1",
          enabled: true,
          tools: [
            TOOL({
              description: "Echoes the arguments it was given.",
              meta: { "io.github.yw0nam.yui/summary": "Echo argv." },
            }),
          ],
          skills: [],
        }),
      ],
    });

    expect(pluginLines(snapshot).tools).toEqual([{ name: "echo_args", summary: "Echo argv." }]);
  });

  it("takes the first sentence of the description's first paragraph", () => {
    const snapshot = SNAPSHOT({
      plugins: [
        PLUGIN({
          id: "p1",
          enabled: true,
          tools: [
            TOOL({
              description: "Look up the weather forecast for a city.\nReturns one line per day.",
            }),
          ],
          skills: [],
        }),
      ],
    });

    expect(pluginLines(snapshot).tools[0]?.summary).toBe(
      "Look up the weather forecast for a city.",
    );
  });

  it("joins a hard-wrapped description into one paragraph", () => {
    const snapshot = SNAPSHOT({
      plugins: [
        PLUGIN({
          id: "p1",
          enabled: true,
          tools: [TOOL({ description: "Look up the weather\nfor a city. Returns JSON." })],
          skills: [],
        }),
      ],
    });

    expect(pluginLines(snapshot).tools[0]?.summary).toBe("Look up the weather for a city.");
  });

  it("leaves out a disabled plugin's tools and skills", () => {
    const snapshot = SNAPSHOT({
      plugins: [
        PLUGIN({
          id: "p1",
          enabled: true,
          tools: [TOOL()],
          skills: [{ name: "hello", description: "Says hello." }],
        }),
        PLUGIN({
          id: "p2",
          enabled: false,
          tools: [TOOL({ name: "hidden_tool" })],
          skills: [{ name: "hidden_skill", description: "Hidden." }],
        }),
      ],
    });

    expect(pluginLines(snapshot)).toEqual({
      tools: [{ name: "echo_args", summary: "", skills: ["hello"] }],
      skills: [
        { name: "hello", description: "Says hello." },
        {
          name: "add-plugin",
          description:
            "Add a new capability to YUI: attach an MCP server or write a small one. Use when the user wants the character to do something no listed tool can.",
        },
      ],
    });
  });

  it("always lists the built-in add-plugin skill, even before a snapshot arrives", () => {
    expect(pluginLines(null).skills).toEqual([
      {
        name: "add-plugin",
        description:
          "Add a new capability to YUI: attach an MCP server or write a small one. Use when the user wants the character to do something no listed tool can.",
      },
    ]);
  });

  it("leaves out a skill with disable-model-invocation and one another plugin's skill hides", () => {
    const snapshot = SNAPSHOT({
      plugins: [
        PLUGIN({
          skills: [
            { name: "notes", description: "Reads notes." },
            { name: "by-hand", description: "Only by hand.", modelInvocable: false },
            { name: "hello", description: "Says hello.", hidden: true },
          ],
        }),
      ],
    });

    expect(pluginLines(snapshot).skills.map((skill) => skill.name)).toEqual([
      "notes",
      "add-plugin",
    ]);
  });

  it("cuts a long summary to 100 characters", () => {
    const snapshot = SNAPSHOT({
      plugins: [
        PLUGIN({
          id: "p1",
          enabled: true,
          tools: [TOOL({ description: `${"a".repeat(149)}.` })],
          skills: [],
        }),
      ],
    });

    expect(pluginLines(snapshot).tools[0]?.summary).toBe("a".repeat(100));
  });
});

describe("findPluginTool", () => {
  it("finds an enabled plugin's tool with its plugin, and ignores a disabled one's", () => {
    const enabled = PLUGIN({ id: "p1", enabled: true, tools: [TOOL()], skills: [] });
    const snapshot = SNAPSHOT({
      plugins: [
        enabled,
        PLUGIN({ id: "p2", enabled: false, tools: [TOOL({ name: "hidden_tool" })], skills: [] }),
      ],
    });

    expect(findPluginTool(snapshot, "echo_args")).toStrictEqual({ tool: TOOL(), plugin: enabled });
    expect(findPluginTool(snapshot, "hidden_tool")).toBeUndefined();
  });
});
