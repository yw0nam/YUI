import { describe, expect, it } from "vitest";
import type { AppConfig } from "../../../config/load";
import {
  avatarFixture,
  guardrailsFixture,
  personaFixture,
} from "../../../config/load-test-helpers";
import { deriveExpressVocabulary } from "./express-vocabulary";

const MOTION_IDS = ["happy", "laugh", "embarrassed"] as const;

describe("deriveExpressVocabulary", () => {
  function baseConfig(): AppConfig {
    return {
      endpoints: {
        chat_base_url: "http://localhost:8643",
        stt_base_url: "http://localhost:5517",
        tts_base_url: "http://localhost:8092",
      },
      avatar: avatarFixture(),
      emotionRegistry: {
        neutral: { candidates: [{ keys: { neutral: 1 } }] },
        happy: { candidates: [{ keys: { happy: 1 } }] },
      },
      motions: {
        idle: {
          vrma_path: "/motions/idle.vrma",
          kind: "ambient",
          loop: true,
          priority: 10,
          interrupt_policy: "ignore",
        },
        drag: {
          vrma_path: "/motions/drag.vrma",
          kind: "reactive",
          loop: false,
          priority: 50,
          interrupt_policy: "replace",
        },
        happy: {
          vrma_path: "/motions/happy.vrma",
          kind: "oneshot",
          loop: false,
          priority: 60,
          interrupt_policy: "replace",
        },
        laugh: {
          vrma_path: "/motions/laugh.vrma",
          kind: "oneshot",
          loop: false,
          priority: 60,
          interrupt_policy: "replace",
        },
        embarrassed: {
          vrma_path: "/motions/embarrassed.vrma",
          kind: "oneshot",
          loop: false,
          priority: 60,
          interrupt_policy: "replace",
        },
        sit: {
          vrma_path: "/motions/sit.vrma",
          kind: "oneshot",
          loop: false,
          priority: 60,
          interrupt_policy: "replace",
          broker_publish: false,
        },
        window_sit: {
          vrma_path: "/motions/sit_01.vrma",
          kind: "state",
          loop: true,
          priority: 55,
          interrupt_policy: "replace",
          broker_publish: false,
        },
      },
      guardrails: {
        debounce_ms: {
          os_event_watcher: 0,
          user_input_source: 0,
          screen_watcher: 5000,
        },
        rate_limit: {
          window_ms: 0,
          tier2_max: 0,
          urgent_max: 0,
          addressed_chain_max: 0,
        },
        attachments: guardrailsFixture().attachments,
      },
      filler: {
        gap_ms: 0,
        gap_jitter_ms: 0,
        max_repeats: 3,
        gap_growth: 2,
        long_wait_ms: 40000,
        pools: {},
      },
      hotkeys: { summon_global: "", push_to_talk: "" },
      screen: {
        prev_dwell_ms: 600000,
        settle_ms: 90000,
        long_session_ms: 2700000,
      },
      persona: personaFixture(),
    };
  }

  it("derives emotion ids from registry keys", () => {
    const p = deriveExpressVocabulary(baseConfig(), null, MOTION_IDS, null, () => true);
    expect([...p.emotionIds].sort()).toEqual(["happy", "neutral"]);
  });

  it("keeps the motion ids the catalog hands it in its order", () => {
    const p = deriveExpressVocabulary(baseConfig(), null, ["wave", "happy"], null, () => true);
    expect(p.motionIds).toEqual(["wave", "happy"]);
  });

  it("publishes no motions when the catalog hands none", () => {
    const p = deriveExpressVocabulary(baseConfig(), null, [], null, () => true);
    expect(p.motionIds).toEqual([]);
  });

  it("carries the published voice spec unchanged", () => {
    const voice = {
      schema: {
        type: "object" as const,
        properties: {
          instructions: { type: "string" as const, description: "How to speak.", maxLength: 200 },
        },
        required: ["instructions"],
        additionalProperties: false as const,
      },
      id: "3fa9c1",
    };
    const p = deriveExpressVocabulary(baseConfig(), voice, MOTION_IDS, null, () => true);
    expect(p.voice).toEqual(voice);
  });

  // A provider that takes no direction derives this on every turn, so it is not a warning.
  it("a null voice spec publishes null", () => {
    const p = deriveExpressVocabulary(baseConfig(), null, MOTION_IDS, null, () => true);
    expect(p.voice).toBeNull();
  });

  it.each(["sitting", "peeking", null] as const)("carries the motion hold %s", (hold) => {
    const p = deriveExpressVocabulary(baseConfig(), null, MOTION_IDS, hold, () => true);
    expect(p.motionHold).toBe(hold);
  });

  it("drops emotion ids the loaded body cannot resolve, keeping the ids it can", () => {
    const p = deriveExpressVocabulary(
      baseConfig(),
      null,
      MOTION_IDS,
      null,
      (id) => id === "neutral",
    );
    expect(p.emotionIds).toEqual(["neutral"]);
  });

  it("leaves emotion ids untouched — the selection curates motions only", () => {
    const p = deriveExpressVocabulary(baseConfig(), null, [], null, () => true);
    expect([...p.emotionIds].sort()).toEqual(["happy", "neutral"]);
  });
});
