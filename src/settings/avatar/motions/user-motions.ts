/** Device-wide custom motion clip library store under yui.user_motions. */
import {
  createPersistedStore,
  isPlainObject,
  localStorageStore,
  type PersistedStorage,
} from "../../persisted-store";

/** One added clip: its opaque clipId, the motion id the agent sees, and its absolute file path. */
export interface UserMotionClip {
  clipId: string;
  motionId: string;
  file: string;
}

export interface UserMotions {
  clips: UserMotionClip[];
}

export type UserMotionsStorage = PersistedStorage<UserMotions>;

const MOTION_ID_MAX = 40;
const CONTROL_CHARS = /\p{Cc}/u;

function isValidMotionId(id: string): boolean {
  return id.length >= 1 && id.length <= MOTION_ID_MAX && !CONTROL_CHARS.test(id);
}

function fileNameStem(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  return base.replace(/\.vrma$/i, "");
}

function importName(fileName: string): string {
  const stem = fileNameStem(fileName)
    .replace(/\p{Cc}/gu, "")
    .trim()
    .slice(0, MOTION_ID_MAX);
  return stem || "motion";
}

function uniqueName(base: string, taken: (name: string) => boolean): string {
  if (!taken(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `_${n}`;
    const candidate = `${base.slice(0, MOTION_ID_MAX - suffix.length)}${suffix}`;
    if (!taken(candidate)) return candidate;
  }
}

function isUserMotionClip(v: unknown): v is UserMotionClip {
  if (!isPlainObject(v)) return false;
  const { clipId, motionId, file } = v as Record<string, unknown>;
  return typeof clipId === "string" && typeof motionId === "string" && typeof file === "string";
}

function parseUserMotions(v: unknown): UserMotions | null {
  if (!isPlainObject(v)) return null;
  const { clips } = v as Record<string, unknown>;
  if (!Array.isArray(clips) || !clips.every(isUserMotionClip)) return null;
  return {
    clips: clips.map((clip) => ({
      clipId: clip.clipId,
      motionId: clip.motionId,
      file: clip.file,
    })),
  };
}

function clipsEqual(a: UserMotions, b: UserMotions): boolean {
  return (
    a.clips.length === b.clips.length &&
    a.clips.every((clip, i) => {
      const other = b.clips[i];
      return (
        other !== undefined &&
        clip.clipId === other.clipId &&
        clip.motionId === other.motionId &&
        clip.file === other.file
      );
    })
  );
}

function cloneUserMotions(v: UserMotions): UserMotions {
  return { clips: v.clips.map((clip) => ({ ...clip })) };
}

export function createUserMotions(opts?: { storage?: UserMotionsStorage }) {
  const core = createPersistedStore<UserMotions>({
    storage: opts?.storage,
    defaults: { clips: [] },
    parse: parseUserMotions,
    equals: clipsEqual,
    clone: cloneUserMotions,
  });

  return {
    get: core.get,
    current: core.current as () => Readonly<UserMotions>,

    add(
      results: Array<{ clipId: string; file: string; fileName: string }>,
      builtInIds: readonly string[],
    ): string[] {
      if (results.length === 0) return [];
      const names: string[] = [];
      core.update((current) => {
        const clips = current.clips.map((clip) => ({ ...clip }));
        const taken = (name: string) =>
          builtInIds.includes(name) || clips.some((clip) => clip.motionId === name);
        for (const result of results) {
          const motionId = uniqueName(importName(result.fileName), taken);
          clips.push({ clipId: result.clipId, motionId, file: result.file });
          names.push(motionId);
        }
        return { clips };
      });
      return names;
    },

    rename(
      clipId: string,
      motionId: string,
      builtInIds: readonly string[],
    ): "ok" | "invalid" | "taken" {
      const trimmed = motionId.trim();
      if (!isValidMotionId(trimmed)) return "invalid";
      let result: "ok" | "invalid" | "taken" = "invalid";
      core.update((current) => {
        const clips = current.clips;
        const clip = clips.find((c) => c.clipId === clipId);
        if (!clip) {
          result = "invalid";
          return current;
        }
        if (
          builtInIds.includes(trimmed) ||
          clips.some((c) => c.clipId !== clipId && c.motionId === trimmed)
        ) {
          result = "taken";
          return current;
        }
        if (clip.motionId === trimmed) {
          result = "ok";
          return current;
        }
        result = "ok";
        return {
          clips: clips.map((c) => (c.clipId === clipId ? { ...c, motionId: trimmed } : { ...c })),
        };
      });
      return result;
    },

    remove(clipId: string): void {
      core.update((current) => {
        if (!current.clips.some((clip) => clip.clipId === clipId)) return current;
        return {
          clips: current.clips
            .filter((clip) => clip.clipId !== clipId)
            .map((clip) => ({ ...clip })),
        };
      });
    },

    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export type UserMotionsStore = ReturnType<typeof createUserMotions>;

/** localStorage-backed UserMotionsStorage adapter. Gracefully ignored where localStorage is unavailable. */
export function localStorageUserMotionsStorage(key = "yui.user_motions"): UserMotionsStorage {
  return localStorageStore<UserMotions>(key, { resolve: false });
}
