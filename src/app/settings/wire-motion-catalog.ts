/** Applies the character's projected motion catalog to the pet renderer and plays settings previews. */
import { resolveUserFileSrc } from "../../config/asset-url";
import type { ConfigStore } from "../../config/store";
import type { Closeness } from "../../contract";
import type { MotionPreview } from "../../io/bridge/settings-bridge";
import { createLogger } from "../../logger";
import type { Renderer } from "../../renderer";
import {
  idleCatalog,
  type MotionCatalog,
  projectMotionCatalog,
} from "../../settings/avatar/motions/motion-catalog";
import type { MotionSettingsStore } from "../../settings/avatar/motions/motion-settings";
import type { UserMotionsStore } from "../../settings/avatar/motions/user-motions";

const log = createLogger("motion-catalog");

export interface MotionCatalogWiring {
  /** The agent motion ids of the current projection, in catalog order. */
  agentMotionIds(): string[];
  /** Calls `cb` after the projection changes from a config or store change. */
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

export async function wireMotionCatalog(deps: MotionCatalogDeps): Promise<MotionCatalogWiring> {
  let catalog: MotionCatalog | null = null;
  let clipUrls: ReadonlySet<string> = new Set();
  let registryJson: string | null = null;
  let disposed = false;
  let revision = 0;
  const listeners = new Set<() => void>();

  const applyCatalog = async (notify: boolean): Promise<void> => {
    const mine = ++revision;
    const clips = await Promise.all(
      deps.userMotions.current().clips.map(async (clip) => ({
        ...clip,
        url: await resolveUserFileSrc(clip.file),
      })),
    );
    if (disposed || mine !== revision) return;
    const projected = projectMotionCatalog(
      deps.config.get().motions,
      clips,
      deps.motionSettings.current(),
    );
    catalog = projected;
    clipUrls = new Set(clips.map((clip) => clip.url));
    const idle = projected.registry.idle;
    if (idle) deps.renderer.setIdleVariants(idleCatalog(idle, deps.getCloseness()));
    const serialized = JSON.stringify(projected.registry);
    if (serialized !== registryJson) {
      registryJson = serialized;
      deps.renderer.setMotionRegistry(projected.registry);
    }
    if (notify) {
      for (const cb of [...listeners]) cb();
    }
  };

  const refresh = (): void => {
    void applyCatalog(true).catch((err) =>
      log.warn("motion_catalog_refresh_failed", { error: String(err) }),
    );
  };

  await applyCatalog(false);

  const offConfig = deps.config.subscribe((_cfg, changed) => {
    if (changed.has("motions")) refresh();
  });
  const offMotions = deps.userMotions.subscribe(refresh);
  const offSettings = deps.motionSettings.subscribe(refresh);
  const offCloseness = deps.subscribeCloseness(() => {
    const idle = catalog?.registry.idle;
    if (idle) deps.renderer.setIdleVariants(idleCatalog(idle, deps.getCloseness()));
  });
  const offPreview = deps.onMotionPreview((preview) => {
    if (deps.isAway()) return;
    const current = catalog;
    if (!current || !Object.hasOwn(current.registry, preview.id)) return;
    const entry = current.registry[preview.id];
    if (!entry) return;
    const known = new Set<string>([entry.vrma_path]);
    if (entry.default_vrma_path !== undefined) known.add(entry.default_vrma_path);
    for (const group of Object.values(current.groups)) {
      if (group.entryId !== preview.id) continue;
      for (const member of group.members) known.add(member.url);
    }
    for (const url of clipUrls) known.add(url);
    if (!known.has(preview.clip)) return;
    deps.renderer.playMotion({ id: preview.id, clip: preview.clip });
  });

  deps.register(() => {
    disposed = true;
    revision++;
    offConfig();
    offMotions();
    offSettings();
    offCloseness();
    offPreview();
    listeners.clear();
  });

  return {
    agentMotionIds: () => (catalog ? [...catalog.agentMotionIds] : []),
    subscribe: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}
