/**
 * test-helpers.ts — shared fixtures for config/load tests.
 * known-good file bundle + in-memory ConfigReader. Mirrors the real configs/*.json shape.
 */

import type { ConfigReader } from "./load";
import type { AvatarConfig } from "./validators/avatar/types";
import type { GuardrailsConfig } from "./validators/guardrails";
import { validatePersona } from "./validators/persona/persona";
import type { PersonaConfig } from "./validators/persona/types";

// ── fixtures (mirror the real configs/*.json) ─────────────────────────────────

/** Full avatar.json — every required tunable section present. */
export function avatarFixture(): AvatarConfig {
  return {
    vrm_url: "/vrms/carlotta.vrm",
    framing: { margin: 0.1, fov: 30 },
    hit_test: {
      hysteresis_margin_px: 8,
      poll_interval_ms: 33,
      debounce_samples: 2,
      alpha_threshold: 0.1,
    },
    gaze: {
      deadDeg: 2,
      headEngageDeg: 6,
      disengageDeg: 45,
      sensitivity: 30,
      maxHeadYaw: 50,
      maxHeadPitch: 30,
      eyeMaxDeg: 25,
      headNeckSplit: 0.6,
      smooth: 10,
      saccadeMinS: 0.8,
      saccadeMaxS: 2.5,
      saccadeYawDeg: 4,
      saccadePitchDeg: 2.5,
      saccadeTrackedDeg: 1.2,
      saccadeSmooth: 16,
      shiftDeg: 30,
    },
    liveliness: {
      blink_median_s: 2.7,
      blink_sigma: 0.97,
      blink_min_s: 1.2,
      blink_max_s: 7.0,
      blink_close_ms: 80,
      blink_hold_ms: 40,
      blink_open_ms: 130,
      double_blink_chance: 0.15,
      double_blink_gap_min_ms: 180,
      double_blink_gap_max_ms: 260,
      gaze_shift_blink_cooldown_ms: 1500,
      breath_period_s: 4,
      breath_deg: 2.52,
      breath_spine_share: 0.4,
      sway_min_period_s: 5,
      sway_max_period_s: 14,
      sway_head_yaw_deg: 4.58,
      sway_head_pitch_deg: 2.86,
      sway_head_roll_deg: 2.86,
      sway_spine_pitch_deg: 2.01,
      sway_spine_roll_deg: 1.15,
      look_min_s: 15,
      look_max_s: 40,
      look_hold_min_s: 2,
      look_hold_max_s: 4,
      look_yaw_deg: 12,
      look_pitch_deg: 5,
      look_smooth: 1.8,
      accent_nod_min_deg: 3,
      accent_nod_max_deg: 4,
      accent_tilt_min_deg: 2.5,
      accent_tilt_max_deg: 3.5,
      accent_min_ms: 350,
      accent_max_ms: 450,
      accent_cooldown_ms: 600,
      clip_ramp_ms: 250,
      clip_breath_weight: 0.5,
    },
    attention: {
      composing_roll_deg: 5,
      roll_smooth: 6,
      listening_avert_s: 1.1,
      listening_avert_gap_s: 7,
      listening_nod_min_s: 3,
      listening_nod_max_s: 5,
      waiting_avert_yaw_min_deg: 12,
      waiting_avert_yaw_max_deg: 18,
      waiting_avert_pitch_min_deg: 8,
      waiting_avert_pitch_max_deg: 12,
      waiting_hold_min_s: 2.5,
      waiting_hold_max_s: 4.5,
      waiting_front_s: 0.5,
      speaking_avert_min_s: 1.5,
      speaking_avert_max_s: 2.2,
      speaking_avert_gap_min_s: 4,
      speaking_avert_gap_max_s: 6,
      speaking_linger_s: 1,
      avert_yaw_min_deg: 10,
      avert_yaw_max_deg: 15,
      avert_pitch_down_deg: 6,
    },
    tap: {
      spam_count: 4,
      spam_window_ms: 3000,
      region_radius_frac: 0.18,
      region_motions: { head: "head_pat", chest: "body_tap", hips: "body_tap" },
      bored_cue: { label: "bored poking" },
      touch_cue_cooldown_ms: 60_000,
      touch_emotion_hold_ms: 4_000,
      pat_hold_ms: 300,
    },
    peek: {
      side_out_frac: 0.28,
      side_in_frac: 0.23,
      inset_frac: 0.12,
      mirror_side: "right",
    },
    walk: {
      interval_min_ms: 30_000,
      interval_max_ms: 60_000,
      distance_min_px: 200,
      distance_max_px: 600,
      floor_tolerance_px: 24,
    },
    perch_walk: {
      dwell_min_ms: 45_000,
      dwell_max_ms: 120_000,
      distance_min_px: 80,
      distance_max_px: 400,
      edge_margin_frac: 0.2,
      level_tolerance_px: 8,
    },
    fall: {
      gravity_px_s2: 1600,
      max_speed_px_s: 1200,
      min_drop_frac: 0.2,
      cue_cooldown_ms: 60_000,
      land_room_frac: 0.5,
      step_off_probability: 0.1,
    },
    descend: { chance: 0.5, climb_down_chance: 0.5 },
    climb: {
      interval_min_ms: 90_000,
      interval_max_ms: 180_000,
      perch_dwell_min_ms: 60_000,
      perch_dwell_max_ms: 120_000,
      max_height_frac: 4,
      hang_frac: 0.3,
      wall_offset_frac: 0.17,
      descent_wall_offset_frac: 0.3,
      ledge_walk_min_frac: 0.5,
      ledge_walk_max_frac: 1.5,
    },
    jump: {
      probability: 0.3,
      height_up_max_frac: 0.5,
      height_down_max_frac: 1,
      gap_max_width_frac: 1.5,
      apex_lift_frac: 0.15,
      takeoff_frac: 0.4,
      land_frac: 0.67,
      flight_timeout_ms: 4000,
    },
    stage: {
      carry_ms: 600,
      carry_extra_ms: 300,
      carry_full_pt: 1200,
      entry_sets: {
        glad: { emotions: ["happy", "surprised"], clips: ["excited", "hi_01", "peek_in", "gaow"] },
        plain: {
          emotions: ["neutral", "relaxed", "curious", "thinking"],
          clips: ["hi_02", "bow", "peek_in", "calm", "peek"],
        },
        glum: { emotions: ["sad", "sleepy", "embarrassed"], clips: ["stretch", "idle_10"] },
      },
      edge_entries: { peek_in: { inset: 0.06 }, peek: { inset: 0.12, play_ms: 11500 } },
      edge_release_ms: 600,
      pickup_hold_ms: 200,
    },
    entrance: {
      wide_width_ratio: 1,
      wide_height_ratio: 1,
      peek_zoom: 2,
      clip_floor_y: 0,
    },
    drag_hold_ms: 5000,
    playful: {
      resist_cooldown_ms: 1_800_000,
      control_reaction_cooldown_ms: 1_800_000,
      look_away_cooldown_ms: 30_000,
      window_kick_cooldown_ms: 1_800_000,
      window_push_wait_min: [20, 40],
      window_push_idle_ms: 10_000,
    },
    gesture_cues: {
      drag_held: { label: "dragged around" },
      window_sit: { label: "sat on window" },
      peek: { label: "peeking" },
      dropped: { label: "dropped from mid-air" },
    },
  };
}

/** Full guardrails.json — debounce, rate limit and attachment caps. */
export function guardrailsFixture(): GuardrailsConfig {
  return {
    debounce_ms: {
      os_event_watcher: 5000,
      user_input_source: 0,
      screen_watcher: 5000,
    },
    rate_limit: {
      window_ms: 3600000,
      tier2_max: 6,
      urgent_max: 120,
      addressed_chain_max: 2,
    },
    attachments: { max_count: 6, max_image_bytes: 5 * 1024 * 1024 },
  };
}

/** A minimal valid persona.json card envelope for one locale. */
function personaCardFixture(name: string, first_mes: string) {
  return {
    spec: "chara_card_v2",
    spec_version: "2.0",
    data: {
      name,
      description: `{{char}} lives on {{user}}'s desktop.`,
      personality: "",
      scenario: "",
      first_mes,
      mes_example: "",
      creator_notes: "",
      system_prompt: "",
      post_history_instructions: "",
      alternate_greetings: [],
      tags: [],
      creator: "YUI",
      character_version: "1",
      extensions: {},
    },
  };
}

/** Full persona.json — framing, user fallback, and one card per UI language. */
export function personaFileFixture() {
  return {
    framing: {
      en: "You are {{char}}, with {{user}}.",
      ja: "{{char}}は{{user}}のそばにいます。",
      ko: "{{char}}는 {{user}} 곁에 있어요.",
    },
    user_fallback: { en: "User", ja: "ユーザー", ko: "사용자" },
    cards: {
      en: personaCardFixture("Yui", "Hi, {{user}}."),
      ja: personaCardFixture("Yui", "こんにちは、{{user}}。"),
      ko: personaCardFixture("Yui", "안녕, {{user}}."),
    },
  };
}

/** The validated persona section of the fixture file. */
export function personaFixture(): PersonaConfig {
  return validatePersona("persona.json", personaFileFixture());
}

/** known-good file bundle. Each test clones and lightly mutates it. */
export function goodFixture(): Record<string, unknown> {
  return {
    "endpoints.json": {
      chat_base_url: "http://localhost:8642",
      stt_base_url: "http://localhost:5517",
      tts_base_url: "http://localhost:8092",
      chat_instructions: "Use the generate_express tool with emotion_id, motion_id, voice.",
    },
    "avatar.json": avatarFixture(),
    "emotion_registry.json": {
      neutral: { candidates: [{ keys: { neutral: 1 } }] },
      happy: { candidates: [{ keys: { happy: 1 } }] },
    },
    "motions.json": {
      idle: {
        vrma_path: "assets/motions/idle.vrma",
        kind: "ambient",
        loop: true,
        priority: 0,
        interrupt_policy: "replace",
      },
      drag: {
        vrma_path: "assets/motions/drag.vrma",
        kind: "reactive",
        loop: true,
        priority: 80,
        interrupt_policy: "replace",
      },
      sit: {
        vrma_path: "assets/motions/sit.vrma",
        kind: "state",
        loop: true,
        priority: 50,
        interrupt_policy: "ignore",
      },
    },
    "guardrails.json": guardrailsFixture(),
    "filler.json": {
      gap_ms: 1000,
      gap_jitter_ms: 300,
      max_repeats: 3,
      gap_growth: 2,
      long_wait_ms: 40000,
      pools: {
        ja: {
          first: ["うーん…", "そうだね…"],
          sleep_talk: ["むにゃ…", "むにゃ… むにゃ…"],
          wake_light: ["はっ…!", "…ね、寝てないよ。"],
          wake_deep: ["んん…", "…ん、起きた。"],
          repeat: ["ええと…", "ちょっと待ってね…"],
          long_wait: ["ちょっと時間かかってるね…"],
          tool: { _default: ["調べてみるね…"] },
          timeout: ["ごめん、諦めちゃった。"],
          unreachable: ["今つながらないみたい。"],
          threads_open: ["スレッド開くね。"],
          threads_raise: ["前に出すね。"],
          ask_allow: ["これでいい?"],
          ask_choose: ["どれにする?"],
          ask_allow_interject: ["あ、これ許可してくれる?"],
          ask_choose_interject: ["あ、どれにする?"],
          resume: ["えっと、続きね。"],
          quit_confirm: ["もう行っちゃうの?"],
        },
        en: {
          first: ["Let me think...", "Hmm..."],
          sleep_talk: ["Mmh...", "Mmnya... mmh..."],
          wake_light: ["Ah...!", "...I wasn't asleep."],
          wake_deep: ["Mmm...", "...Mm, I'm up."],
          repeat: ["Well...", "Just a sec..."],
          long_wait: ["This is taking a bit…"],
          tool: { _default: ["Let me check…"] },
          timeout: ["Sorry, I gave up waiting."],
          unreachable: ["I can't connect right now."],
          threads_open: ["Opening Threads."],
          threads_raise: ["Bringing it up."],
          ask_allow: ["Can you allow this?"],
          ask_choose: ["Which one?"],
          ask_allow_interject: ["Oh, can you allow this first?"],
          ask_choose_interject: ["Oh, which one?"],
          resume: ["Now, where was I..."],
          quit_confirm: ["You're leaving already?"],
        },
        ko: {
          first: ["음…", "그건…"],
          sleep_talk: ["흠냐…", "흠냐… 흠냐…"],
          wake_light: ["앗…!", "…아, 안 잤어."],
          wake_deep: ["으음…", "…응, 깼어."],
          repeat: ["글쎄…", "잠깐만…"],
          long_wait: ["좀 오래 걸리네…"],
          tool: { _default: ["잠깐 찾아볼게…"] },
          timeout: ["미안, 포기했어."],
          unreachable: ["지금 연결이 안 돼."],
          threads_open: ["스레드 창 열게."],
          threads_raise: ["앞으로 낼게."],
          ask_allow: ["이거 허락해 줄래?"],
          ask_choose: ["골라 줄래?"],
          ask_allow_interject: ["아, 이거 허락해 줄래?"],
          ask_choose_interject: ["아, 어느 쪽이 좋아?"],
          resume: ["어디까지 말했더라…?"],
          quit_confirm: ["벌써 가려고?"],
        },
      },
    },
    "hotkeys.json": { summon_global: "CmdOrCtrl+Shift+Y", push_to_talk: "" },
    "screen.json": {
      prev_dwell_ms: 600000,
      settle_ms: 90000,
      long_session_ms: 2700000,
    },
    "persona.json": personaFileFixture(),
  };
}

/** Reader over an in-memory map. Rejects when a file is absent (tests missing-file propagation). */
export function readerOf(map: Record<string, unknown>): ConfigReader {
  return async (file) => {
    if (!(file in map)) {
      throw new Error(`fake reader: missing ${file}`);
    }
    return map[file];
  };
}
