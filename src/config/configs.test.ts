import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { agentTriggerableMotionIds } from "../settings/avatar/motions/motion-catalog";
import { validateAvatar } from "./validators/avatar";
import { validateEndpoints } from "./validators/endpoints";
import { validateGuardrails } from "./validators/guardrails";
import { validateHotkeys } from "./validators/hotkeys";
import { validateMotions } from "./validators/motions";
import { validatePersona } from "./validators/persona/persona";
import { validateScreen } from "./validators/screen";

const read = (rel: string): any => JSON.parse(readFileSync(resolve(process.cwd(), rel), "utf-8"));

const SHIPPED: Array<[string, (file: string, raw: unknown) => unknown]> = [
  ["configs/endpoints.json", validateEndpoints],
  ["configs/avatar.json", validateAvatar],
  ["configs/guardrails.json", validateGuardrails],
  ["configs/screen.json", validateScreen],
  ["configs/hotkeys.json", validateHotkeys],
  ["configs/motions.json", validateMotions],
  ["configs/persona.json", validatePersona],
];

it.each(SHIPPED)("passes the shipped %s through its validator", (file, validate) => {
  expect(() => validate(file, read(file))).not.toThrow();
});

describe("configs/persona.json", () => {
  const persona = validatePersona("configs/persona.json", read("configs/persona.json"));

  it("ships card descriptions of 6712, 3800 and 3336 characters", () => {
    expect(persona.cards.en.description).toHaveLength(6712);
    expect(persona.cards.ko.description).toHaveLength(3800);
    expect(persona.cards.ja.description).toHaveLength(3336);
  });
});

describe("configs/endpoints.json", () => {
  const ep = read("configs/endpoints.json");

  it.each([
    "chat_base_url",
    "stt_base_url",
    "tts_base_url",
    "chat_model",
    "tts_speaker",
  ])("ships no %s, which stays unset until the user sets one", (key) => {
    expect(ep).not.toHaveProperty(key);
  });

  it("names generate_express and its three channels in the chat_instructions nudge", () => {
    for (const name of ["generate_express", "emotion_id", "motion_id", "voice"]) {
      expect(ep.chat_instructions, name).toContain(name);
    }
  });

  it("keeps chat_instructions provider-neutral: no preferred caption language", () => {
    expect(ep.chat_instructions).not.toMatch(/japanese/i);
  });
});

describe("configs/avatar.json", () => {
  const a = read("configs/avatar.json");
  const m = read("configs/motions.json");
  const emotions = read("configs/emotion_registry.json");

  it("points the default vrm_url at a VRM shipped under resources/", () => {
    expect(a.vrm_url).toMatch(/^\/vrms\/.+\.vrm$/);
    expect(existsSync(resolve(process.cwd(), "resources", a.vrm_url.replace(/^\//, "")))).toBe(
      true,
    );
  });

  it("offers the default vrm_url in the available[] manifest", () => {
    expect(a.available.map((o: { url: string }) => o.url)).toContain(a.vrm_url);
  });

  it("names only registered motions and emotions for the tap regions", () => {
    for (const [region, id] of Object.entries(a.tap.region_motions)) {
      expect(m, `region_motions.${region}`).toHaveProperty([id as string]);
    }
    for (const [region, id] of Object.entries(a.tap.region_emotions ?? {})) {
      expect(emotions, `region_emotions.${region}`).toHaveProperty([id as string]);
    }
  });

  it("taps the chest and hips through body_tap and pats the head through head_pat", () => {
    expect(a.tap.region_motions).toEqual({
      head: "head_pat",
      chest: "body_tap",
      hips: "body_tap",
    });
  });

  it("names closeness_motions only for region motions, each target a registered motion", () => {
    const used = Object.values(a.tap.region_motions);
    expect(a.tap.closeness_motions).toEqual({
      head_pat: { closer: "head_pat_closer", distant: "head_pat_distant" },
      body_tap: { closer: "body_tap_closer", distant: "body_tap_distant" },
    });
    for (const [id, targets] of Object.entries<Record<string, string>>(a.tap.closeness_motions)) {
      expect(used, `closeness_motions.${id}`).toContain(id);
      for (const target of Object.values(targets)) {
        expect(m, `closeness_motions.${id} -> ${target}`).toHaveProperty([target]);
      }
    }
  });

  it("holds the press-and-hold head pat on a looping motion", () => {
    expect(m[a.tap.region_motions.head].loop).toBe(true);
  });

  it("declares no gaze key the validator does not read", () => {
    expect(Object.keys(a.gaze).sort()).toEqual([
      "deadDeg",
      "disengageDeg",
      "eyeMaxDeg",
      "headEngageDeg",
      "headNeckSplit",
      "maxHeadPitch",
      "maxHeadYaw",
      "saccadeMaxS",
      "saccadeMinS",
      "saccadePitchDeg",
      "saccadeSmooth",
      "saccadeTrackedDeg",
      "saccadeYawDeg",
      "sensitivity",
      "shiftDeg",
      "smooth",
    ]);
  });

  it("names stage entry clips that are registered motions", () => {
    expect(a.stage).toHaveProperty(["entry_sets", "plain"]);
    const sets = Object.values(a.stage.entry_sets) as Array<{ clips: string[] }>;
    const clips = sets.flatMap((set) => set.clips);
    for (const id of [...clips, ...Object.keys(a.stage.edge_entries)]) {
      expect(m, `stage clip ${id}`).toHaveProperty([id]);
    }
    for (const id of Object.keys(a.stage.edge_entries)) {
      expect(clips, `edge entry ${id}`).toContain(id);
    }
  });

  it("ships built-in touch/gesture cues as label-only (context is persona judgment, not client data)", () => {
    const builtIn: Array<[string, object]> = [
      ...Object.entries(a.tap.region_cues ?? {}).map(
        ([region, cue]) => [`tap.region_cues.${region}`, cue] as [string, object],
      ),
      ["tap.bored_cue", a.tap.bored_cue],
      ...Object.entries(a.gesture_cues).map(
        ([key, cue]) => [`gesture_cues.${key}`, cue] as [string, object],
      ),
    ];
    for (const [path, cue] of builtIn) {
      expect(Object.keys(cue), path).toEqual(["label"]);
    }
  });
});

describe("configs/motions.json", () => {
  const m = read("configs/motions.json");

  const NECOCOYA_CLIPS: Array<[string, string[]]> = [
    ["hi_01", ["/motions/hi_01.vrma"]],
    ["hi_02", ["/motions/hi_02.vrma"]],
    ["bow", ["/motions/bow.vrma"]],
    ["excited", ["/motions/excited.vrma"]],
    ["banzai", ["/motions/banzai.vrma"]],
    ["peace", ["/motions/peace_01.vrma", "/motions/peace_02.vrma"]],
    ["flustered", ["/motions/flustered.vrma"]],
    ["startled", ["/motions/startled.vrma"]],
    ["stretch", ["/motions/stretch.vrma"]],
    ["gaow", ["/motions/gaow.vrma"]],
    ["peek_in", ["/motions/peek_in.vrma"]],
    ["orz", ["/motions/orz.vrma"]],
    ["shy", ["/motions/shy_01.vrma", "/motions/shy_02.vrma"]],
    ["sleep", ["/motions/sleep.vrma"]],
  ];

  it.each(NECOCOYA_CLIPS)("registers %s with its exact clip files", (id, paths) => {
    expect(m[id]?.vrma_path, `${id}.vrma_path`).toBe(paths[0]);
    expect(m[id]?.variants ?? [paths[0]], `${id}.variants`).toEqual(paths);
    for (const path of paths) {
      expect(existsSync(resolve(process.cwd(), "public", path.replace(/^\//, ""))), path).toBe(
        true,
      );
    }
  });

  it.each(
    NECOCOYA_CLIPS.filter(([id]) => !["flustered", "startled", "shy"].includes(id)),
  )("registers %s off the agent vocabulary", (id) => {
    expect(m[id]?.broker_publish, `${id}.broker_publish`).toBe(false);
  });

  // kind decides whether a finishing oneshot returns to the clip (ambient/state); loop decides
  // whether the player holds the clip until it clears it or waits for the clip to end itself.
  it.each([
    ["idle", "ambient", true],
    ["drag", "reactive", true],
    ["peek", "state", true],
    ["window_sit", "state", true],
    ["walk", "reactive", true],
    ["falling", "reactive", true],
    ["landing", "oneshot", false],
    ["climb_up", "reactive", true],
    ["climb_up_done", "oneshot", false],
    ["climb_down", "reactive", true],
    ["climb_down_landing", "oneshot", false],
    ["jump", "oneshot", false],
    ["thinking", "state", true],
    ["head_pat", "reactive", true],
    ["chair_sit_down", "oneshot", false],
    ["chair_watch_in", "oneshot", false],
    ["chair_watch", "state", true],
    ["chair_doze_in_01", "oneshot", false],
    ["chair_doze_01", "reactive", true],
    ["chair_wake_01", "oneshot", false],
    ["chair_doze_in_02", "oneshot", false],
    ["chair_doze_02", "reactive", true],
    ["chair_wake_02", "oneshot", false],
    ["chair_stand_up", "oneshot", false],
  ])("registers %s, a clip the client plays, as kind %s with loop %s", (id, kind, loop) => {
    expect(m[id]?.kind, id).toBe(kind);
    expect(m[id]?.loop, id).toBe(loop);
  });

  it.each([
    "dance",
    "embarrassed",
    "flustered",
    "happy",
    "laugh",
    "sheepish",
    "shy",
    "startled",
    "sulk",
  ])("registers the agent-selectable %s as a oneshot that ends by itself", (id) => {
    expect(m[id]?.kind, id).toBe("oneshot");
    expect(m[id]?.loop, id).toBe(false);
  });

  it.each([
    ["head_pat_closer", "idle_14"],
    ["head_pat_distant", "suneru"],
    ["body_tap", "embarrassed"],
    ["body_tap_closer", "shy_02"],
    ["body_tap_distant", "suneru"],
  ])("maps the touch clip %s to %s.vrma", (id, clip) => {
    expect(m[id]?.vrma_path).toBe(`/motions/${clip}.vrma`);
    expect(m[id]?.grounded).toBe(true);
  });

  it.each([
    ["head_pat_closer", "reactive", true, true],
    ["head_pat_distant", "reactive", true, true],
    ["body_tap", "oneshot", false, undefined],
    ["body_tap_closer", "oneshot", false, undefined],
    ["body_tap_distant", "oneshot", false, undefined],
  ])("plays %s as kind %s, loop %s, pingpong %s, as its neutral clip does", (id, kind, loop, pingpong) => {
    expect(m[id]?.kind).toBe(kind);
    expect(m[id]?.loop).toBe(loop);
    expect(m[id]?.pingpong).toBe(pingpong);
  });

  it("keeps the touch clips off the agent vocabulary but embarrassed on it", () => {
    const vocabulary = agentTriggerableMotionIds(m);
    for (const id of [
      "head_pat_closer",
      "head_pat_distant",
      "body_tap",
      "body_tap_closer",
      "body_tap_distant",
    ]) {
      expect(vocabulary, id).not.toContain(id);
      expect(m[id]?.broker_publish, id).toBe(false);
    }
    expect(vocabulary).toContain("embarrassed");
  });

  it("keeps the tool clips and their seated twins off the agent vocabulary", () => {
    const vocabulary = agentTriggerableMotionIds(m);
    const standing = ["tool_pull", "tool_tap", "tool_push", "tool_puzzled", "tool_solved"];
    const seated = standing.map((id) => id.replace("tool_", "tool_sit_"));
    for (const id of [...standing, ...seated]) {
      expect(vocabulary, id).not.toContain(id);
      expect(m[id]?.broker_publish, id).toBe(false);
    }
  });

  it("keeps the chair clips off the agent vocabulary, with their travel into and out of the seat", () => {
    const vocabulary = agentTriggerableMotionIds(m);
    const ids = Object.keys(m).filter((id) => id.startsWith("chair_"));
    expect(ids).toHaveLength(10);
    for (const id of ids) {
      expect(vocabulary, id).not.toContain(id);
      expect(m[id].root_keep_xz, `${id}.root_keep_xz`).toBe(true);
    }
  });

  it("keeps the foreign-window kick and push clips off the agent vocabulary with grounded xz travel", () => {
    const vocabulary = agentTriggerableMotionIds(m);
    const expected: Array<[string, string, boolean]> = [
      ["window_kick", "oneshot", false],
      ["window_push_in", "oneshot", false],
      ["window_push_heave", "oneshot", false],
      ["window_push_out", "oneshot", false],
    ];
    for (const [id, kind, loop] of expected) {
      expect(vocabulary, id).not.toContain(id);
      expect(m[id]?.broker_publish, `${id}.broker_publish`).toBe(false);
      expect(m[id]?.grounded, `${id}.grounded`).toBe(true);
      expect(m[id]?.root_keep_xz, `${id}.root_keep_xz`).toBe(true);
      expect(m[id]?.priority, `${id}.priority`).toBe(65);
      expect(m[id]?.interrupt_policy, `${id}.interrupt_policy`).toBe("replace");
      expect(m[id]?.kind, `${id}.kind`).toBe(kind);
      expect(m[id]?.loop, `${id}.loop`).toBe(loop);
    }
  });

  it("gives idle the closer and distant pools the owner picked, each holding the baseline", () => {
    const path = (names: string[]) => names.map((n) => `/motions/${n}.vrma`);
    expect(m.idle.closeness_variants).toEqual({
      closer: path([
        "idle_14",
        "idle_04",
        "idle_13",
        "idle_07",
        "idle_01",
        "idle_06",
        "calm",
        "idle_02",
        "idle_03",
        "idle_09",
        "idle_10",
        "idle_12",
        "idle_05",
        "hi_01",
        "hi_02",
        "stretch",
      ]),
      distant: path(["idle_14", "calm", "stretch", "idle_01", "idle_10"]),
    });
    for (const pool of Object.values<string[]>(m.idle.closeness_variants)) {
      expect(pool).toContain(m.idle.vrma_path);
    }
  });

  it("ships dance and talk as variant pools", () => {
    for (const id of ["dance", "talk"]) {
      expect(m[id].variants?.length, `${id}.variants`).toBeGreaterThanOrEqual(2);
    }
  });

  it("keeps idle's baseline clip inside its own variant pool, so the selection cannot empty it", () => {
    expect(m.idle.variants).toContain(m.idle.vrma_path);
  });

  it.each([
    ["walk", "thinking", "a backend turn takes the clip mid-stroll"],
    ["falling", "drag", "a pickup takes the body mid-fall"],
    ["idle", "jump", "the jump outranks the idle the walk handed back"],
    ["jump", "drag", "a pickup ends the jump"],
  ])("ranks %s below %s so %s", (lower, higher) => {
    expect(m[lower].priority).toBeLessThan(m[higher].priority);
  });

  it("keeps thinking on the ignore policy, so a lower-ranked clip cannot take the TTFT filler", () => {
    expect(m.thinking.interrupt_policy).toBe("ignore");
  });

  it("points thinking at the free idle_04 stand-in when its purchased clip is absent", () => {
    expect(m.thinking.fallback).toBe("thinking_free");
    expect(m.thinking_free.vrma_path).toBe("/motions/idle_04.vrma");
    expect(m.thinking_free.broker_publish).toBe(false);
  });

  it("locks the root vertically on the climb clips alone", () => {
    const locked = Object.entries(m)
      .filter(([, e]: [string, any]) => e.root_lock_y === true)
      .map(([id]) => id);
    expect(locked.sort()).toEqual([
      "climb_down",
      "climb_down_landing",
      "climb_up",
      "climb_up_done",
    ]);
  });

  it("refuses a renderer-only default_vrma_path in a motion config", () => {
    expect(() =>
      validateMotions("configs/motions.json", {
        idle: {
          vrma_path: "/motions/calm.vrma",
          kind: "ambient",
          loop: true,
          priority: 10,
          interrupt_policy: "ignore",
          default_vrma_path: "/motions/calm.vrma",
        },
      }),
    ).toThrow(/default_vrma_path/);
  });
});

describe("configs/motions.json and its clips", () => {
  const m = read("configs/motions.json");
  const clipsOf = (entry: any): string[] => [
    entry.vrma_path,
    ...(entry.variants ?? []),
    ...Object.values<string[]>(entry.closeness_variants ?? {}).flat(),
  ];
  const clipFiles = (): Set<string> =>
    new Set(
      readdirSync(resolve(process.cwd(), "public/motions"), { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name),
    );

  it("names a bundled clip for every motion, or a purchased one with a bundled fallback", () => {
    const files = clipFiles();
    const discrepancies: string[] = [];
    for (const [id, entry] of Object.entries<any>(m)) {
      for (const path of clipsOf(entry)) {
        if (path.startsWith("/motions/")) {
          if (!files.has(path.slice("/motions/".length))) {
            discrepancies.push(`${id}: ${path} has no file under public/motions/`);
          }
        } else if (path.startsWith("/purchased_motions/")) {
          const fallbackClip =
            entry.fallback === undefined ? undefined : m[entry.fallback]?.vrma_path;
          if (
            typeof fallbackClip !== "string" ||
            !fallbackClip.startsWith("/motions/") ||
            !files.has(fallbackClip.slice("/motions/".length))
          ) {
            discrepancies.push(
              `${id}: ${path} needs a registered fallback whose own clip is bundled`,
            );
          }
        } else {
          discrepancies.push(`${id}: ${path} is neither /motions/ nor /purchased_motions/`);
        }
      }
    }
    expect(discrepancies).toEqual([]);
  });

  it("names every clip file under public/motions/ from one motion", () => {
    const named = new Set(
      Object.values<any>(m)
        .flatMap(clipsOf)
        .filter((path) => path.startsWith("/motions/")),
    );
    const discrepancies = [...clipFiles()]
      .filter((name) => name.endsWith(".vrma") && !named.has(`/motions/${name}`))
      .map((name) => `public/motions/${name} is named by no motion`);
    expect(discrepancies).toEqual([]);
  });

  it("gives every motion one row in the docs/guide/motions.md catalog table", () => {
    const lines = readFileSync(resolve(process.cwd(), "docs/guide/motions.md"), "utf-8").split(
      "\n",
    );
    const head = lines.findIndex((line) => line.startsWith("| id | kind |"));
    expect(
      head,
      "docs/guide/motions.md has no `| id | kind |` catalog table",
    ).toBeGreaterThanOrEqual(0);
    const cells: string[] = [];
    for (const line of lines.slice(head + 1)) {
      if (!line.startsWith("|")) break;
      if (/^\|\s*:?-/.test(line)) continue;
      cells.push(line.split("|")[1].trim());
    }
    const discrepancies: string[] = [];
    const listed = new Set<string>();
    for (const cell of cells) {
      const id = /^`([^`]+)`$/.exec(cell)?.[1];
      if (id === undefined) {
        discrepancies.push(`the catalog table's first cell ${cell} is not a backticked id`);
        continue;
      }
      if (!Object.hasOwn(m, id)) {
        discrepancies.push(`the catalog table lists ${id}, which is no registered motion`);
      }
      if (listed.has(id)) discrepancies.push(`the catalog table lists ${id} twice`);
      listed.add(id);
    }
    for (const id of Object.keys(m)) {
      if (!listed.has(id)) discrepancies.push(`${id} has no row in the catalog table`);
    }
    expect(discrepancies).toEqual([]);
  });

  it("registers entrance_peek and entrance_pop with launch framing flags and keeps them off the agent vocabulary", () => {
    const vocabulary = agentTriggerableMotionIds(m);
    for (const id of ["entrance_peek", "entrance_pop"] as const) {
      expect(m[id], `${id} entry`).toEqual({
        vrma_path: `/motions/${id}.vrma`,
        grounded: false,
        root_lock_y: false,
        root_keep_xz: false,
        kind: "oneshot",
        loop: false,
        priority: 78,
        interrupt_policy: "replace",
        fade_ms: 0,
        broker_publish: false,
      });
      expect(vocabulary, id).not.toContain(id);
    }
  });

  it("ships entrance_peek.vrma and entrance_pop.vrma with VRM 1.0 preset-only expressions and no lookAt track", () => {
    const vrm1Presets = new Set([
      "happy",
      "angry",
      "sad",
      "relaxed",
      "surprised",
      "aa",
      "ih",
      "ou",
      "ee",
      "oh",
      "blink",
      "blinkLeft",
      "blinkRight",
      "lookUp",
      "lookDown",
      "lookLeft",
      "lookRight",
      "neutral",
    ]);
    for (const fileName of ["entrance_peek.vrma", "entrance_pop.vrma"]) {
      const filePath = resolve(process.cwd(), "public/motions", fileName);
      expect(existsSync(filePath), `${fileName} exists under public/motions/`).toBe(true);
      const buf = readFileSync(filePath);
      expect(buf.toString("ascii", 0, 4), `${fileName} GLB magic`).toBe("glTF");
      const jsonLen = buf.readUInt32LE(12);
      expect(buf.toString("ascii", 16, 20), `${fileName} JSON chunk`).toBe("JSON");
      const gltf = JSON.parse(buf.toString("utf-8", 20, 20 + jsonLen));
      const vrma = gltf.extensions?.VRMC_vrm_animation;
      expect(vrma, `${fileName} VRMC_vrm_animation`).toBeDefined();
      expect(vrma.lookAt, `${fileName} lookAt`).toBeUndefined();
      expect(Object.keys(vrma.expressions?.custom ?? {}), `${fileName} custom expressions`).toEqual(
        [],
      );
      const presetKeys = Object.keys(vrma.expressions?.preset ?? {});
      expect(presetKeys.length, `${fileName} preset expressions`).toBeGreaterThan(0);
      for (const key of presetKeys) {
        expect(vrm1Presets.has(key), `${fileName} preset ${key}`).toBe(true);
      }
    }
  });
});
