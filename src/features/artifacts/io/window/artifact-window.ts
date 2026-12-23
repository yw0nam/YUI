/**
 * A pet window's zero-privilege Artifact window controller.
 *
 * Non-always-on-top, focus-preserving, one in-memory artifact at a time.
 * Every show/update awaits a bounded `presented` acknowledgment keyed by
 * (generation, version), and every `open_link` op is resolved against the
 * owner's own parsed https:// allowlist for the active generation and version.
 */

import type { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { ScreenRect } from "../../../../contract";
import { screenWindow } from "../../../../io/window/geometry/tauri-frame-window";
import { createAppWindow } from "../../../../io/window/openers/create-app-window";
import { createReadyWindowController } from "../../../../io/window/openers/ready-window";
import { createSerialQueue } from "../../../../io/window/serial-queue";
import { createLogger } from "../../../../logger";
import { windowLabel } from "../../../../settings/preset/pet-windows";
import { isTauri } from "../../../../tauri-env";
import { extractArtifactLinks, normalizeHttpsUrl } from "../artifact-links";
import type { ArtifactKind, ArtifactPayload, ShowArtifactInput } from "../artifact-types";
import type { ArtifactBridge } from "../bridge/artifact-bridge";

const log = createLogger("artifact-window");

/** Symmetric exit fade (`--yui-dur-fast`) before destroying the window. */
const EXIT_MS = 140;
/** Wait bound for the page to confirm a payload was rendered. */
const PRESENT_TIMEOUT_MS = 5_000;

export interface ArtifactWindowState {
  last: { id: string; title: string } | null;
  open: boolean;
}

export type ArtifactShowResult = { id: string; updated: boolean } | { error: string };

export interface ArtifactWindowController {
  show(input: ShowArtifactInput): Promise<ArtifactShowResult>;
  reopen(): Promise<ArtifactShowResult>;
  close(): void;
  clearHistory(): void;
  isOpen(): boolean;
  onState(cb: (state: ArtifactWindowState) => void): () => void;
  dispose(): void;
}

/** The Artifact window's label: "artifact" beside main, `artifact-<id>` beside a bound pet window. */
export const artifactWindowLabel = (presetId: string | null): string =>
  presetId === null ? "artifact" : windowLabel("artifact", presetId);

async function windowOf(label: string) {
  const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  return WebviewWindow.getByLabel(label);
}

interface PendingAck {
  generation: number;
  version: number;
  timer: ReturnType<typeof setTimeout>;
  resolve(result: ArtifactShowResult): void;
}

export function createArtifactWindowController(deps: {
  presetId: string | null;
  name: () => string;
  rect(kind: ArtifactKind): Promise<ScreenRect & { side: "left" | "right" }>;
  rectInPlace(kind: ArtifactKind, frame: ScreenRect): Promise<ScreenRect>;
  bridge: Pick<ArtifactBridge, "emitShow" | "emitEnter" | "emitClose" | "onOp">;
  openUrl(url: string): Promise<void>;
  away?: { get(): boolean; subscribe(cb: (hidden: boolean) => void): () => void };
}): ArtifactWindowController {
  const label = artifactWindowLabel(deps.presetId);
  const url =
    deps.presetId === null
      ? "artifact.html"
      : `artifact.html?preset=${encodeURIComponent(deps.presetId)}`;
  const queue = createSerialQueue();
  const stateListeners = new Set<(state: ArtifactWindowState) => void>();

  let ready: ReturnType<typeof createReadyWindowController<ArtifactPayload>> | null = null;
  let generation = 0;
  let version = 0;
  let shown = false;
  let visible = false;
  let side: "left" | "right" = "right";
  let placed: { x: number; y: number } | null = null;
  let userMoved = false;
  let leaving: ReturnType<typeof setTimeout> | undefined;
  let leavingGeneration: number | undefined;
  let lastPayload: ArtifactPayload | null = null;
  let pendingPayload: ArtifactPayload | null = null;
  let activeKind: ArtifactKind = "markdown";
  let activeId: string | null = null;
  let activeLinks = new Map<string, string>();
  let pendingAck: PendingAck | null = null;
  let offPetMove: (() => void) | undefined;
  let petMovePending = false;
  let petMoveToken = 0;
  let awayHidden = deps.away?.get() ?? false;
  let disposed = false;

  const currentState = (): ArtifactWindowState => ({
    last: lastPayload ? { id: lastPayload.id, title: lastPayload.title } : null,
    open: visible,
  });

  function notify(): void {
    const snapshot = currentState();
    for (const cb of stateListeners) cb(snapshot);
  }

  function settlePending(result: ArtifactShowResult): void {
    const pending = pendingAck;
    if (!pending) return;
    pendingAck = null;
    clearTimeout(pending.timer);
    pending.resolve(result);
  }

  async function destroy(): Promise<void> {
    await (await windowOf(label))?.destroy();
  }

  function detachPetMove(): void {
    petMoveToken++;
    petMovePending = false;
    offPetMove?.();
    offPetMove = undefined;
  }

  function cancelLeaving(): void {
    clearTimeout(leaving);
    leaving = undefined;
    leavingGeneration = undefined;
  }

  function teardownWindow(destroyNative = true): void {
    cancelLeaving();
    detachPetMove();
    if (ready) {
      ready.dispose();
      ready = null;
    }
    shown = false;
    visible = false;
    placed = null;
    userMoved = false;
    activeId = null;
    activeLinks = new Map();
    if (destroyNative && isTauri()) queue(destroy);
    notify();
  }

  function failOpen(error?: unknown): void {
    if (error !== undefined) {
      log.error("artifact_window_open_failed", { label, error: String(error) });
    }
    settlePending({ error: "couldn't open artifact window" });
    teardownWindow(true);
  }

  async function noticeDrag(win: WebviewWindow): Promise<ScreenRect> {
    const frame = await screenWindow(win).frame();
    if (placed !== null && (Math.abs(frame.x - placed.x) > 1 || Math.abs(frame.y - placed.y) > 1)) {
      userMoved = true;
    }
    return frame;
  }

  /** Places the window beside her and records where it landed. */
  async function placeBesideHer(win: WebviewWindow): Promise<void> {
    const at = await deps.rect(activeKind);
    if (leaving !== undefined) return;
    const sw = screenWindow(win);
    await sw.setFrame(at);
    const origin = await sw.frame();
    placed = { x: origin.x, y: origin.y };
    side = at.side;
  }

  async function repositionIfFollowing(): Promise<void> {
    if (!ready || leaving !== undefined || userMoved || awayHidden) return;
    const win = await windowOf(label);
    if (!win) return;
    await noticeDrag(win);
    if (userMoved) return;
    await placeBesideHer(win);
  }

  /** Gives an open window the height of its new kind; one the user dragged keeps its place. */
  async function resizeForKind(): Promise<void> {
    if (!ready || leaving !== undefined) return;
    const win = await windowOf(label);
    if (!win || leaving !== undefined) return;
    const frame = await noticeDrag(win);
    if (leaving !== undefined) return;
    if (userMoved) {
      const at = await deps.rectInPlace(activeKind, frame);
      if (leaving !== undefined) return;
      await screenWindow(win).setFrame(at);
      return;
    }
    if (awayHidden) return;
    await placeBesideHer(win);
  }

  function ensurePetMoveListener(): void {
    if (offPetMove || petMovePending || !isTauri()) return;
    const token = ++petMoveToken;
    petMovePending = true;
    void screenWindow()
      .onMoved(() => {
        queue(repositionIfFollowing);
      })
      .then((unlisten) => {
        if (token !== petMoveToken || disposed || !ready) {
          unlisten();
          return;
        }
        petMovePending = false;
        offPetMove = unlisten;
      })
      .catch((error) => {
        if (token === petMoveToken) petMovePending = false;
        log.warn("artifact_pet_move_listen_failed", { error: String(error) });
      });
  }

  function createNative(life: object, lifeGeneration: number): void {
    queue(async () => {
      try {
        const at = await deps.rect(activeKind);
        if (ready !== life || generation !== lifeGeneration) return;
        side = at.side;
        const win = await createAppWindow(label, {
          url,
          title: "YUI",
          x: at.x,
          y: at.y,
          width: at.width,
          height: at.height,
          resizable: false,
          decorations: false,
          transparent: true,
          shadow: false,
          alwaysOnTop: false,
          skipTaskbar: true,
          focus: false,
          acceptFirstMouse: true,
        });
        placed = { x: at.x, y: at.y };
        if (awayHidden) {
          await win
            .hide()
            .catch((error) =>
              log.warn("artifact_window_hide_failed", { label, error: String(error) }),
            );
        }
      } catch (error) {
        if (ready === life && generation === lifeGeneration) failOpen(error);
      }
    });
  }

  function ensureReady(): void {
    if (ready) return;
    const lifeGeneration = ++generation;
    const life = createReadyWindowController<ArtifactPayload>({
      label,
      create: () => createNative(life, lifeGeneration),
      emitOpen: (payload) => deps.bridge.emitShow(label, payload),
      onReady: (cb) =>
        deps.bridge.onOp((op) => {
          if (op.op === "ready") cb();
        }),
      onError: (error) => {
        if (generation === lifeGeneration) failOpen(error);
      },
    });
    ready = life;
    life.prepare();
  }

  function close(): void {
    if (!ready || leaving !== undefined) return;
    const closeGen = generation;
    visible = false;
    settlePending({ error: "couldn't open artifact window" });
    deps.bridge.emitClose(label, closeGen);
    notify();
    if (!shown) {
      teardownWindow(true);
      return;
    }
    leavingGeneration = closeGen;
    leaving = setTimeout(() => {
      if (leavingGeneration !== closeGen) return;
      teardownWindow(true);
    }, EXIT_MS);
  }

  const offAway = deps.away?.subscribe((hidden) => {
    awayHidden = hidden;
    if (hidden) {
      if (visible) {
        visible = false;
        notify();
      }
      return;
    }
    if (!ready || leaving !== undefined || visible) return;
    const life = ready;
    // A page that has not presented yet enters from its own acknowledgment.
    const enters = shown;
    const stale = () => awayHidden || ready !== life || leaving !== undefined;
    queue(async () => {
      const win = await windowOf(label);
      if (!win || stale()) return;
      await repositionIfFollowing();
      if (stale()) return;
      await win.show();
      if (stale() || !enters) return;
      ensurePetMoveListener();
      visible = true;
      deps.bridge.emitEnter(label, side);
      notify();
    });
  });

  const offOp = deps.bridge.onOp((op) => {
    switch (op.op) {
      case "ready":
        break;
      case "close":
        if (op.generation === generation || (op.generation === 0 && !shown)) close();
        break;
      case "presented": {
        if (!pendingAck) return;
        if (op.generation !== pendingAck.generation || op.version !== pendingAck.version) return;
        const wasShown = shown;
        shown = true;
        if (!awayHidden) {
          visible = true;
          ensurePetMoveListener();
          if (!wasShown) deps.bridge.emitEnter(label, side);
        } else {
          visible = false;
        }
        notify();
        settlePending({ id: activeId ?? "", updated: Boolean(pendingPayload?.updated) });
        break;
      }
      case "open_link": {
        if (op.generation !== generation || op.version !== version) return;
        const rawUrl = activeLinks.get(op.linkId);
        if (!rawUrl) return;
        const safe = normalizeHttpsUrl(rawUrl);
        if (!safe) return;
        void deps.openUrl(safe).catch((error) => {
          log.warn("artifact_open_link_failed", { label, error: String(error) });
        });
        break;
      }
    }
  });

  function show(input: ShowArtifactInput): Promise<ArtifactShowResult> {
    if (disposed || !isTauri()) {
      return Promise.resolve({ error: "couldn't open artifact window" });
    }
    // Cancel any in-flight close animation on the active generation before sending the replacement payload.
    const resumingClosing = leaving !== undefined;
    if (resumingClosing) cancelLeaving();

    const wasActive = ready !== null && shown && !resumingClosing;
    const id = input.artifact_id ?? crypto.randomUUID();
    const updated = wasActive && activeId === id;

    // A close can have cut the last resize short, so a window that was closing is sized again.
    const resize = ready !== null && (activeKind !== input.kind || resumingClosing);
    settlePending({ error: "superseded by a newer artifact" });
    ensureReady();
    if (!ready) return Promise.resolve({ error: "couldn't open artifact window" });

    const nextVersion = ++version;
    const links = extractArtifactLinks(input.kind, input.content);
    const payload: ArtifactPayload = {
      id,
      title: input.title,
      kind: input.kind,
      ...(input.language !== undefined ? { language: input.language } : {}),
      content: input.content,
      shownAt: Date.now(),
      updated,
      version: nextVersion,
      generation,
      name: deps.name(),
      links,
    };

    activeKind = input.kind;
    if (resize) queue(resizeForKind);
    activeId = id;
    activeLinks = new Map(links.map((link) => [link.id, link.url]));
    pendingPayload = payload;
    if (!awayHidden) visible = true;

    return new Promise<ArtifactShowResult>((resolve) => {
      const timer = setTimeout(() => {
        if (pendingAck?.version !== nextVersion || pendingAck?.generation !== generation) return;
        // Preserve an already-open sheet if only an in-place update failed to ack.
        if (wasActive) {
          settlePending({ error: "artifact update timed out" });
        } else {
          failOpen();
        }
      }, PRESENT_TIMEOUT_MS);
      pendingAck = {
        generation,
        version: nextVersion,
        timer,
        resolve: (result) => {
          if (!("error" in result) && pendingPayload?.version === nextVersion) {
            lastPayload = pendingPayload;
            notify();
          }
          resolve(result);
        },
      };
      ready!.open(payload);
      if (resumingClosing && !awayHidden) {
        deps.bridge.emitEnter(label, side);
      }
    });
  }

  return {
    show,
    reopen() {
      if (!lastPayload) return Promise.resolve({ error: "no recent artifact" });
      return show({
        artifact_id: lastPayload.id,
        title: lastPayload.title,
        kind: lastPayload.kind,
        ...(lastPayload.language !== undefined ? { language: lastPayload.language } : {}),
        content: lastPayload.content,
      });
    },
    close,
    clearHistory() {
      lastPayload = null;
      notify();
    },
    isOpen: () => visible || (ready !== null && !awayHidden),
    onState(cb) {
      stateListeners.add(cb);
      return () => stateListeners.delete(cb);
    },
    dispose() {
      disposed = true;
      offAway?.();
      offOp();
      settlePending({ error: "couldn't open artifact window" });
      teardownWindow(true);
      lastPayload = null;
      stateListeners.clear();
    },
  };
}
