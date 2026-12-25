/** Applies the character's projected motion catalog to the pet renderer and plays settings previews. */
import type { ConfigStore } from "../../config/store";
import type { Closeness } from "../../contract";
import type { MotionPreview } from "../../io/bridge/settings-bridge";
import type { Renderer } from "../../renderer";
import {
  idleCatalog,
  type MotionCatalog,
  previewClips,
  projectMotionCatalog,
} from "../../settings/avatar/motions/motion-catalog";
import type { MotionSettingsStore } from "../../settings/avatar/motions/motion-settings";
import type { UserMotionsStore } from "../../settings/avatar/motions/user-motions";

export interface MotionCatalogWiring {
  /** The agent motion ids of the current projection, in catalog order. */
  agentMotionIds(): string[];
  /** Calls `cb` after the projection changes from a config or store change. */
  subscribe(cb: () => void): () => void;
  /** Whether her voice is speaking; false waits SPEAKING_HOLD_MS before the closeness pool returns. */
  setSpeaking(speaking: boolean): void;
}

/** How long after her voice ends the closeness idle pool returns. */
const SPEAKING_HOLD_MS = 2000;

export interface MotionCatalogDeps {
  config: Pick<ConfigStore, "get" | "subscribe">;
  userMotions: Pick<UserMotionsStore, "current" | "subscribe">;
  motionSettings: Pick<MotionSettingsStore, "current" | "subscribe">;
  getCloseness: () => Closeness;
  subscribeCloseness: (cb: () => void) => () => void;
  /** Resolves one clip's app-data path to a webview URL synchronously for boot. */
  resolveClipUrl: (file: string) => string;
  renderer: Pick<Renderer, "setIdleVariants" | "setMotionRegistry" | "playMotion">;
  onMotionPreview: (cb: (preview: MotionPreview) => void) => () => void;
  isAway: () => boolean;
  register: (dispose: () => void) => void;
}

export function wireMotionCatalog(deps: MotionCatalogDeps): MotionCatalogWiring {
  let catalog: MotionCatalog | null = null;
  let registryJson: string | null = null;
  const listeners = new Set<() => void>();
  let speaking = false;
  let speakingTimer: ReturnType<typeof setTimeout> | undefined;

  const applyIdleVariants = (): void => {
    const idle = catalog?.registry.idle;
    deps.renderer.setIdleVariants(idle ? idleCatalog(idle, deps.getCloseness(), speaking) : []);
  };

  const clearSpeakingTimer = (): void => {
    if (speakingTimer === undefined) return;
    clearTimeout(speakingTimer);
    speakingTimer = undefined;
  };

  const setSpeaking = (next: boolean): void => {
    clearSpeakingTimer();
    if (next) {
      if (speaking) return;
      speaking = true;
      applyIdleVariants();
      return;
    }
    if (!speaking) return;
    // 72 % of the pauses between spoken sentences in the December logs are 2 s or less.
    speakingTimer = setTimeout(() => {
      speakingTimer = undefined;
      speaking = false;
      applyIdleVariants();
    }, SPEAKING_HOLD_MS);
  };

  const applyCatalog = (notify: boolean): void => {
    const clips = deps.userMotions.current().clips.map((clip) => ({
      ...clip,
      url: deps.resolveClipUrl(clip.file),
    }));
    const projected = projectMotionCatalog(
      deps.config.get().motions,
      clips,
      deps.motionSettings.current(),
    );
    catalog = projected;
    applyIdleVariants();
    const serialized = JSON.stringify(projected.registry);
    if (serialized !== registryJson) {
      registryJson = serialized;
      deps.renderer.setMotionRegistry(projected.registry);
    }
    if (notify) {
      for (const cb of [...listeners]) cb();
    }
  };

  const refresh = (): void => applyCatalog(true);

  // Subscribe before the first apply so a change during startup is not missed.
  const offConfig = deps.config.subscribe((_cfg, changed) => {
    if (changed.has("motions")) refresh();
  });
  const offMotions = deps.userMotions.subscribe(refresh);
  const offSettings = deps.motionSettings.subscribe(refresh);
  const offCloseness = deps.subscribeCloseness(applyIdleVariants);
  const offPreview = deps.onMotionPreview((preview) => {
    if (deps.isAway()) return;
    const current = catalog;
    if (!current || !previewClips(current, preview.id).includes(preview.clip)) return;
    deps.renderer.playMotion({ id: preview.id, clip: preview.clip });
  });

  applyCatalog(false);

  deps.register(() => {
    offConfig();
    offMotions();
    offSettings();
    offCloseness();
    offPreview();
    clearSpeakingTimer();
    listeners.clear();
  });

  return {
    agentMotionIds: () => (catalog ? [...catalog.agentMotionIds] : []),
    subscribe: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    setSpeaking,
  };
}
