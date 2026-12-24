/**
 * client-tools.test.ts — the client-side tool registry and the generate_express tool.
 *
 * The registry is the general engine's data: any tool with {name, definition, execute} plugs in.
 * generate_express is the first registration, and its schema is derived from the published emotion /
 * motion / voice vocabulary — never a hardcoded enum.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { VoiceSchema } from "../../../contract";
import type { ExpressVocabulary } from "../vocabulary/express-vocabulary";
import { createAddressCharacterTool } from "./address-character";
import { createAvatarTools } from "./avatar";
import { type ClientTool, createClientToolRegistry, createClientTools } from "./client-tools";
import { createGenerateExpressTool } from "./express";
import { createSetMoodTool } from "./mood";
import { createRateRelationTool } from "./relation";
import { stubYuiRunPorts } from "./run/yui-run-test-ports";
import { createYuiRunTool } from "./run/yui-run-tool";

/** An OpenAI-shaped voice schema, as the adapter publishes it. */
const OPENAI_SCHEMA: VoiceSchema = {
  type: "object",
  properties: {
    instructions: { type: "string", description: "How to speak.", maxLength: 200 },
  },
  required: ["instructions"],
  additionalProperties: false,
};

/** The published vocabulary (deriveExpressVocabulary) is the schema's only source. */
const vocab = (over: Partial<ExpressVocabulary> = {}): ExpressVocabulary => ({
  emotionIds: ["neutral", "happy", "sad"],
  motionIds: ["dance", "calm"],
  motionHold: null,
  voice: { schema: OPENAI_SCHEMA, id: "3fa9c1" },
  ...over,
});

// ─────────────────────────────────────────────────────────────────────────────
// generate_express definition
// ─────────────────────────────────────────────────────────────────────────────

describe("createGenerateExpressTool — definition", () => {
  it("is a function tool named generate_express", () => {
    const tool = createGenerateExpressTool(() => vocab());
    expect(tool.name).toBe("generate_express");
    expect(tool.definition.type).toBe("function");
    expect(tool.definition.function.name).toBe("generate_express");
    expect(tool.definition.function.description.length).toBeGreaterThan(0);
  });

  it("derives the emotion_id and motion_id enums from the published vocabulary", () => {
    const props = createGenerateExpressTool(() => vocab()).definition.function.parameters
      .properties;
    expect(props.emotion_id).toMatchObject({ type: "string", enum: ["neutral", "happy", "sad"] });
    expect(props.motion_id).toMatchObject({ type: "string", enum: ["dance", "calm"] });
  });

  it("declares strength beside emotion_id with the low, medium, high enum", () => {
    const props = createGenerateExpressTool(() => vocab()).definition.function.parameters
      .properties;
    expect(props.strength).toEqual({
      type: "string",
      description:
        "how strongly emotion_id shows; send it with emotion_id in the same cue; omit for the full expression",
      enum: ["low", "medium", "high"],
    });
    expect(Object.keys(props)).toEqual(["emotion_id", "strength", "motion_id", "voice"]);
  });

  it("keeps every field optional and refuses extra properties", () => {
    const params = createGenerateExpressTool(() => vocab()).definition.function.parameters;
    expect(params.type).toBe("object");
    expect(params.additionalProperties).toBe(false);
    expect("required" in params).toBe(false);
  });

  it("declares the published voice schema with the direction description", () => {
    const props = createGenerateExpressTool(() => vocab()).definition.function.parameters
      .properties;
    expect(props.voice).toEqual({
      type: "object",
      properties: {
        instructions: { type: "string", description: "How to speak.", maxLength: 200 },
      },
      required: ["instructions"],
      additionalProperties: false,
      description: "how the speech around this call is spoken; omit it for a plain reading",
    });
  });

  it("omits voice and never names it when the provider has no voice schema", () => {
    const tool = createGenerateExpressTool(() => vocab({ voice: null }));
    expect("voice" in tool.definition.function.parameters.properties).toBe(false);
    expect(tool.definition.function.description).not.toMatch(/voice/i);
  });

  it("reflects a changed vocabulary — an added emotion and motion land in the enums", () => {
    const props = createGenerateExpressTool(() =>
      vocab({ emotionIds: ["neutral", "angry"], motionIds: ["dance", "wave"] }),
    ).definition.function.parameters.properties;
    expect(props.emotion_id).toMatchObject({ enum: ["neutral", "angry"] });
    expect(props.motion_id).toMatchObject({ enum: ["dance", "wave"] });
  });

  // An empty enum is not a legal narrowing — some providers reject it, and the ones that accept it
  // leave the model a parameter it can never fill. The property goes away instead.
  it("omits motion_id entirely when the curated motion vocabulary is empty", () => {
    const params = createGenerateExpressTool(() => vocab({ motionIds: [] })).definition.function
      .parameters;
    expect("motion_id" in params.properties).toBe(false);
    expect(Object.keys(params.properties)).toEqual(["emotion_id", "strength", "voice"]);
  });

  it("drops body motion from the description when motion_id is omitted", () => {
    const withMotion = createGenerateExpressTool(() => vocab()).definition.function.description;
    const without = createGenerateExpressTool(() => vocab({ motionIds: [] })).definition.function
      .description;
    expect(withMotion).toContain("body motion");
    expect(without).not.toContain("body motion");
    expect(without).toContain("voice");
  });

  it("ends the description with the positive direction sentence", () => {
    const description = createGenerateExpressTool(() => vocab()).definition.function.description;
    expect(
      description.endsWith("Arguments carry direction; the words to say stay in the reply."),
    ).toBe(true);
    expect(description).not.toContain("Spoken words never go in the arguments.");
  });

  it("resolves execute to ok and is one-way — its result tells the model nothing", async () => {
    const tool = createGenerateExpressTool(() => vocab());
    await expect(tool.execute({ emotion_id: "happy" })).resolves.toBe("ok");
    expect(tool.oneWay).toBe(true);
  });

  it("keeps the schema byte-identical across a hold while execute reports the dropped motion", async () => {
    const live = vocab();
    const tool = createGenerateExpressTool(() => live);
    const schema = JSON.stringify(tool.definition);

    expect(await tool.execute({ motion_id: "dance" })).toBe("ok");
    live.motionHold = "sitting";
    expect(JSON.stringify(tool.definition)).toBe(schema);
    expect(await tool.execute({ emotion_id: "happy" })).toBe("ok");
    expect(await tool.execute({ motion_id: "dance" })).toBe(
      "partial: motion_id dropped, the body holds its sitting pose",
    );
  });

  it("reads the hold from the live vocabulary at execution, not the creation snapshot", async () => {
    const live = vocab();
    const tool = createGenerateExpressTool(() => live);
    live.motionHold = "peeking";
    await expect(tool.execute({ motion_id: "dance" })).resolves.toBe(
      "partial: motion_id dropped, the body holds its peeking pose",
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// registry
// ─────────────────────────────────────────────────────────────────────────────

const dummyTool = (name: string, result = "done"): ClientTool => ({
  name,
  definition: {
    type: "function",
    function: {
      name,
      description: `dummy ${name}`,
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  execute: vi.fn(async () => result),
  waitMs: 2000,
});

describe("createClientToolRegistry", () => {
  it("publishes every registered definition in registration order", () => {
    const registry = createClientToolRegistry([
      createGenerateExpressTool(() => vocab()),
      dummyTool("get_weather"),
    ]);
    expect(registry.definitions().map((d) => d.function.name)).toEqual([
      "generate_express",
      "get_weather",
    ]);
  });

  it("looks a tool up by its exact name", () => {
    const weather = dummyTool("get_weather");
    const registry = createClientToolRegistry([createGenerateExpressTool(() => vocab()), weather]);
    expect(registry.get("get_weather")).toBe(weather);
    expect(registry.get("generate_express")?.name).toBe("generate_express");
  });

  it("returns undefined for a name the client did not register", () => {
    const registry = createClientToolRegistry([createGenerateExpressTool(() => vocab())]);
    expect(registry.get("unknown_tool")).toBeUndefined();
  });

  it("declares nothing when empty", () => {
    expect(createClientToolRegistry([]).definitions()).toEqual([]);
  });
});

describe("createClientTools", () => {
  it("declares generate_express then the avatar tools it is given", () => {
    const avatarTools = createAvatarTools(
      () => null,
      async () => [],
    );
    expect(createClientTools(() => vocab(), avatarTools).map((tool) => tool.name)).toEqual([
      "generate_express",
      "body_action",
    ]);
  });

  it("declares generate_express alone when given no avatar tools", () => {
    expect(createClientTools(() => vocab()).map((tool) => tool.name)).toEqual(["generate_express"]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// catalog drift-guard
// ─────────────────────────────────────────────────────────────────────────────

describe("docs/reference/client-tools.md catalog", () => {
  it("has a row for every tool the client declares", () => {
    const doc = readFileSync(
      resolve(__dirname, "../../../../docs/reference/client-tools.md"),
      "utf8",
    );
    // The catalog is the table above the first section heading.
    const catalog = doc.slice(0, doc.indexOf("\n## "));
    const rows = new Set([...catalog.matchAll(/^\| `([^`]+)` \|/gm)].map((m) => m[1]));
    const names = createClientTools(
      () => vocab(),
      [
        createRateRelationTool({ store: { rate: vi.fn() }, targets: () => [] }),
        createSetMoodTool({ store: { set: vi.fn(), clear: vi.fn() } }),
        createAddressCharacterTool({ targets: () => [], record: vi.fn() }),
        ...createAvatarTools(
          () => null,
          async () => [],
        ),
        createYuiRunTool(stubYuiRunPorts()),
      ],
    ).map((tool) => tool.name);

    expect(names).toEqual([
      "generate_express",
      "rate_relation",
      "set_mood",
      "address_character",
      "body_action",
      "yui_run",
    ]);
    expect(names.filter((name) => !rows.has(name))).toEqual([]);
  });
});
