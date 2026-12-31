/** The filler.json phrase-pool and loop-timing types and their validation. */
import type { EmotionId } from "../../contract";
import { EMOTION_IDS } from "./emotion-registry";
import { assertValid, ConfigError, isObject } from "./shared";

/** TTFT filler language — closed union, never crosses the backend wire. */
export const FILLER_LANGS = ["ja", "en", "ko"] as const;
export type FillerLang = (typeof FILLER_LANGS)[number];

/** The tiers that hold one list of phrases; `tool` holds one list per tool. */
export const LIST_TIERS = [
  "first",
  "sleep_talk",
  "wake_light",
  "wake_deep",
  "repeat",
  "long_wait",
  "timeout",
  "unreachable",
  "threads_open",
  "threads_raise",
  "ask_allow",
  "ask_choose",
  "ask_allow_interject",
  "ask_choose_interject",
  "resume",
  "quit_confirm",
] as const;

/** Per-language filler phrase pool, one list per waiting tier. */
export interface FillerPool {
  /** Phrases for the first filler utterance (immediate acknowledgment). */
  first: string[];
  /** Phrases for a doze loop's start and a turn that finds her dozing. */
  sleep_talk: string[];
  /** Phrases spoken once her eyes open, after a turn woke her from the light doze. */
  wake_light: string[];
  /** Phrases spoken once her eyes open, after a turn woke her from the deep doze. */
  wake_deep: string[];
  /** Phrases for subsequent filler utterances (still-thinking backchannels). */
  repeat: string[];
  /** Phrase for the single utterance once repeats are exhausted and the wait keeps going. */
  long_wait: string[];
  /** Per-tool_id acknowledgment phrases; `_default` covers an id with no specific entry. */
  tool: Record<string, string[]>;
  /** Phrases spoken when a user turn fails with network_stall. */
  timeout: string[];
  /** Phrases spoken when a user turn fails with network_drop. */
  unreachable: string[];
  /** Phrases spoken before the Threads window opens for a changed Thread. */
  threads_open: string[];
  /** Phrases spoken before a covered Threads window comes to the front. */
  threads_raise: string[];
  /** Phrases spoken before an Ask that needs the user's permission. */
  ask_allow: string[];
  /** Phrases spoken before an Ask that asks the user to choose. */
  ask_choose: string[];
  /** Phrases spoken when she breaks off mid-speech to ask for permission. */
  ask_allow_interject: string[];
  /** Phrases spoken when she breaks off mid-speech to ask the user to choose. */
  ask_choose_interject: string[];
  /** Phrases spoken when she returns to the line a break-off interrupted. */
  resume: string[];
  /** Phrases spoken while she holds the Quit pill and asks before YUI quits. */
  quit_confirm: string[];
}

/** One kind of filler line. */
export type FillerTier = keyof FillerPool;

/** configs/filler.json — TTFT filler phrases + loop timing. */
export interface FillerConfig {
  /** Silence (ms) between filler utterances — base. */
  gap_ms: number;
  /** Random ± jitter (ms) added to gap_ms each repeat. */
  gap_jitter_ms: number;
  /** Repeats allowed after the first phrase before falling back to long_wait. */
  max_repeats: number;
  /** Multiplier applied to gap_ms per repeat (exponential backoff). */
  gap_growth: number;
  /** Silence (ms) after the last spoken filler/tool utterance or activity event before the
   * single long_wait phrase fires — once per turn, un-jittered. */
  long_wait_ms: number;
  /** The emotion each kind of line is spoken with; a kind with no entry has none. */
  emotions?: Partial<Record<FillerTier, EmotionId>>;
  /** Per-language filler phrase pools. */
  pools: Partial<Record<FillerLang, FillerPool>>;
}

/** Validates a string[] filler tier (first, sleep_talk, wake_light, wake_deep, repeat, long_wait, timeout, unreachable, threads_open, threads_raise, ask_allow, ask_choose, ask_allow_interject, ask_choose_interject, resume, quit_confirm). Returns cleaned array or records issues. */
function validateFillerTier(issues: string[], tier: unknown, path: string): string[] {
  if (!Array.isArray(tier)) {
    issues.push(`${path} must be an array (got: ${JSON.stringify(tier)})`);
    return [];
  }
  const out: string[] = [];
  let clean = true;
  for (let i = 0; i < tier.length; i++) {
    if (typeof tier[i] !== "string") {
      issues.push(`${path}[${i}] must be a string (got: ${JSON.stringify(tier[i])})`);
      clean = false;
    } else {
      out.push(tier[i] as string);
    }
  }
  return clean ? out : [];
}

/** Validates the tool tier — an object of tool_id (or "_default") to a string[] tier. */
function validateFillerToolTier(
  issues: string[],
  tool: unknown,
  path: string,
): Record<string, string[]> {
  if (!isObject(tool)) {
    issues.push(`${path} must be an object (got: ${JSON.stringify(tool)})`);
    return {};
  }
  const out: Record<string, string[]> = {};
  let clean = true;
  for (const key of Object.keys(tool)) {
    const before = issues.length;
    const list = validateFillerTier(issues, tool[key], `${path}.${key}`);
    if (issues.length > before) clean = false;
    else out[key] = list;
  }
  return clean ? out : {};
}

/** Validates the emotion of each kind of line — an object of tier to emotion id. */
function validateFillerEmotions(
  issues: string[],
  raw: unknown,
): Partial<Record<FillerTier, EmotionId>> {
  const out: Partial<Record<FillerTier, EmotionId>> = {};
  if (!isObject(raw)) {
    issues.push(`emotions must be an object (got: ${JSON.stringify(raw)})`);
    return out;
  }
  for (const [key, value] of Object.entries(raw)) {
    if (key !== "tool" && !(LIST_TIERS as readonly string[]).includes(key)) {
      issues.push(`emotions.${key} is an unknown key (allowed: tool | ${LIST_TIERS.join(" | ")})`);
    } else if (!EMOTION_IDS.has(value as EmotionId)) {
      issues.push(`emotions.${key} must be an emotion id (got: ${JSON.stringify(value)})`);
    } else {
      out[key as FillerTier] = value as EmotionId;
    }
  }
  return out;
}

export function validateFiller(file: string, raw: unknown): FillerConfig {
  if (!isObject(raw)) throw new ConfigError(file, ["not an object"]);
  const issues: string[] = [];

  /** Whether obj[key] is a finite number ≥ 0. Otherwise records an issue and returns 0. */
  const nonNegNum = (key: string): number => {
    const v = raw[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
      issues.push(`${key} must be a finite number >= 0 (got: ${JSON.stringify(v)})`);
      return 0;
    }
    return v;
  };

  const gap_ms = nonNegNum("gap_ms");
  const gap_jitter_ms = nonNegNum("gap_jitter_ms");

  const max_repeats_raw = raw.max_repeats;
  let max_repeats = 0;
  if (
    typeof max_repeats_raw !== "number" ||
    !Number.isInteger(max_repeats_raw) ||
    max_repeats_raw < 0
  ) {
    issues.push(`max_repeats must be an integer >= 0 (got: ${JSON.stringify(max_repeats_raw)})`);
  } else {
    max_repeats = max_repeats_raw;
  }

  const gap_growth_raw = raw.gap_growth;
  let gap_growth = 1;
  if (
    typeof gap_growth_raw !== "number" ||
    !Number.isFinite(gap_growth_raw) ||
    gap_growth_raw < 1
  ) {
    issues.push(`gap_growth must be a finite number >= 1 (got: ${JSON.stringify(gap_growth_raw)})`);
  } else {
    gap_growth = gap_growth_raw;
  }

  const long_wait_ms = nonNegNum("long_wait_ms");

  const emotions =
    raw.emotions === undefined ? undefined : validateFillerEmotions(issues, raw.emotions);

  // pools: object whose keys are restricted to FillerLang; each value is a full FillerPool —
  // every tier required (config is ours, no "old data" concern the way user settings have).
  const rawPools = raw.pools;
  const pools: Partial<Record<FillerLang, FillerPool>> = {};
  if (!isObject(rawPools)) {
    issues.push(`pools must be an object (got: ${JSON.stringify(rawPools)})`);
  } else if (Object.keys(rawPools).length === 0) {
    issues.push("pools must contain at least one language (ja | en | ko)");
  } else {
    for (const key of Object.keys(rawPools)) {
      if (!(FILLER_LANGS as readonly string[]).includes(key)) {
        issues.push(`pools.${key} is an unknown key (allowed: ja | en | ko)`);
        continue;
      }
      const lang = key as FillerLang;
      const entry = rawPools[lang];
      if (!isObject(entry)) {
        issues.push(`pools.${lang} must be an object (got: ${JSON.stringify(entry)})`);
        continue;
      }
      const first = validateFillerTier(issues, entry.first, `pools.${lang}.first`);
      const sleep_talk = validateFillerTier(issues, entry.sleep_talk, `pools.${lang}.sleep_talk`);
      const wake_light = validateFillerTier(issues, entry.wake_light, `pools.${lang}.wake_light`);
      const wake_deep = validateFillerTier(issues, entry.wake_deep, `pools.${lang}.wake_deep`);
      const repeat = validateFillerTier(issues, entry.repeat, `pools.${lang}.repeat`);
      const long_wait = validateFillerTier(issues, entry.long_wait, `pools.${lang}.long_wait`);
      const timeout = validateFillerTier(issues, entry.timeout, `pools.${lang}.timeout`);
      const unreachable = validateFillerTier(
        issues,
        entry.unreachable,
        `pools.${lang}.unreachable`,
      );
      const threads_open = validateFillerTier(
        issues,
        entry.threads_open,
        `pools.${lang}.threads_open`,
      );
      const threads_raise = validateFillerTier(
        issues,
        entry.threads_raise,
        `pools.${lang}.threads_raise`,
      );
      const ask_allow = validateFillerTier(issues, entry.ask_allow, `pools.${lang}.ask_allow`);
      const ask_choose = validateFillerTier(issues, entry.ask_choose, `pools.${lang}.ask_choose`);
      const ask_allow_interject = validateFillerTier(
        issues,
        entry.ask_allow_interject,
        `pools.${lang}.ask_allow_interject`,
      );
      const ask_choose_interject = validateFillerTier(
        issues,
        entry.ask_choose_interject,
        `pools.${lang}.ask_choose_interject`,
      );
      const resume = validateFillerTier(issues, entry.resume, `pools.${lang}.resume`);
      const quit_confirm = validateFillerTier(
        issues,
        entry.quit_confirm,
        `pools.${lang}.quit_confirm`,
      );
      const tool = validateFillerToolTier(issues, entry.tool, `pools.${lang}.tool`);
      pools[lang] = {
        first,
        sleep_talk,
        wake_light,
        wake_deep,
        repeat,
        long_wait,
        tool,
        timeout,
        unreachable,
        threads_open,
        threads_raise,
        ask_allow,
        ask_choose,
        ask_allow_interject,
        ask_choose_interject,
        resume,
        quit_confirm,
      };
    }
  }

  assertValid(file, issues);
  return {
    gap_ms,
    gap_jitter_ms,
    max_repeats,
    gap_growth,
    long_wait_ms,
    ...(emotions && { emotions }),
    pools,
  };
}
