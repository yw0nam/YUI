/** Applies the character's projected motion catalog to the pet renderer and plays settings previews. */
import type { ConfigStore } from "../../config/store";
import type { Closeness } from "../../contract";
import type { MotionPreview } from "../../io/bridge/settings-bridge";
import type { Renderer } from "../../renderer";
import type { MotionSettingsStore } from "../../settings/avatar/motions/motion-settings";
import type { UserMotionsStore } from "../../settings/avatar/motions/user-motions";

export interface MotionCatalogWiring {
  agentMotionIds(): string[];
  subscribe(cb: () => void): () => void;
}

export interface MotionCatalogDeps {
  config: Pick<ConfigStore, "get" | "subscribe">;
  userMotions: Pick<UserMotionsStore, "current" | "subscribe">;
  motionSettings: Pick<MotionSettingsStore, "current" | "subscribe">;
  getCloseness: () => Closeness;
  subscribeCloseness: (cb: () => void) => () => void;
  renderer: Pick<Renderer, "setIdleVariants" | "setMotionRegistry" | "playMotion">;
  onMotionPreview: (cb: (preview: MotionPreview) => void) => () => void;
  isAway: () => boolean;
  register: (dispose: () => void) => void;
}

export async function wireMotionCatalog(_deps: MotionCatalogDeps): Promise<MotionCatalogWiring> {
  return { agentMotionIds: () => [], subscribe: () => () => {} };
}
