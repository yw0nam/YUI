/** The Tauri window drop and resize sources, the avatar RPC executor, and keep-on-screen. */
import type { GestureCuesConfig, PeekConfig } from "../../config/validators/avatar/types";
import type { Posture, WindowRect } from "../../contract";
import type { EventBus } from "../../dispatcher/core/event-bus";
import {
  createWindowDropSource,
  type DropSettle,
  type WindowDropSource,
} from "../../dispatcher/sources/gesture/window-drop/window-drop-source";
import { type AvatarExecutor, createAvatarExecutor } from "../../io/bridge/inbox/avatar-executor";
import { onAvatarRpc, respondAvatarRpc } from "../../io/bridge/inbox/avatar-rpc";
import {
  attachKeepOnScreen,
  createKeepOnScreenPause,
  type KeepOnScreenHandle,
} from "../../io/window/geometry/keep-on-screen";
import { toScreenMonitor } from "../../io/window/geometry/screen-geometry-physical";
import { wasWindowDragging } from "../../io/window/pet/gesture/window-drag";
import { createWindowResizeSource } from "../../io/window/pet/window-resize-source";
import type { Logger } from "../../logger";
import type { Renderer } from "../../renderer";
import type { AgentNotifySettings } from "../../settings/backend/agent-notify-settings";
import { isTauri } from "../../tauri-env";

/**
 * Window-sit drop + ctrl+wheel resize producers, the agent loopback ingress bind, and the
 * avatar RPC executor that answers the ingress's `/avatar/*` bridge.
 * Tauri-only — getCurrentWindow()/invoke/listen require the Tauri runtime; in a plain browser
 * (Vite dev) this is skipped so bootstrap continues. The returned handle owns teardown and
 * forwards user-drag interruption once the asynchronous Tauri executor is ready.
 */
export function wireWindowSources(deps: {
  bound?: boolean;
  bus: EventBus;
  renderer: Renderer;
  peekActive: () => boolean;
  getPeekConfig: () => PeekConfig;
  getGestureCues: () => GestureCuesConfig;
  agentNotifySettings: { get(): AgentNotifySettings };
  /** Current physical posture, for the avatar RPC state answer. */
  getPosture: () => Posture;
  /** Currently loaded VRM, for the avatar RPC state answer. */
  getVrm: () => { id: string; label: string } | null;
  /** Record that the avatar just relocated on its own — a successful move_to restamps posture. */
  noteAvatarMoved: () => void;
  /** An agent command is taking the avatar — ambient motion yields to it. Its return
   *  value, when a promise, resolves once a travel that motion parked has settled. */
  noteAgentMove: () => void | Promise<void>;
  /** A drag release that caught nothing — the character falls from where she hangs; settles once she is down. */
  onDragMiss: () => Promise<void>;
  /** This window's drop comes to rest: seated, peeking, or down after any fall. */
  onDropSettled?: (outcome: DropSettle) => void;
  /** A move_to left the window mid-air — the character falls from where the spot put her. */
  onRelocated: () => Promise<void>;
  /** An armed sit lost its host — the character falls from where the seat was. */
  onSitLost: () => void;
  /** The crossfade to window_sit a drop plays in place before the seat is taken. */
  sitDown: () => Promise<"done" | "lost">;
  /** The applied Ctrl+wheel resize bounds — the window-geometry store's record. */
  onResizeApplied?: (bounds: { x: number; y: number; width: number; height: number }) => void;
  /** This window's drag release, before the drop settles — the mover that held her gives her size back. */
  onDropped?: () => Promise<void>;
  /** The OS drag release settled — the window-geometry store saves the position. */
  onDragReleased?: () => Promise<void>;
  /** True while Ctrl+wheel is ignored: a travel parks the window, or a hold keeps her geometry. */
  isResizeLocked?: () => boolean;
  log: Logger;
}): Pick<
  WindowDropSource,
  "adoptSit" | "armedSit" | "suspendSit" | "resumeSit" | "abandonSit" | "release"
> & {
  noteUserDrag(): void;
  noteUserDragEnd(): void;
  /** The avatar RPC executor once the asynchronous Tauri init created it, null until then. */
  getAvatarExecutor(): AvatarExecutor | null;
  /** Pause the keep-on-screen guard while a travel parks the window itself, or a hold asks it. */
  setKeepOnScreenPaused(holder: "travel" | "hold", paused: boolean): void;
  /** Settles once the Ctrl+wheel resizes already accepted have landed. */
  resizeSettled(): Promise<void>;
  dispose(): void;
} {
  const {
    bus,
    renderer,
    peekActive,
    getPeekConfig,
    getGestureCues,
    agentNotifySettings,
    getPosture,
    getVrm,
    noteAvatarMoved,
    noteAgentMove,
    onRelocated,
    log,
  } = deps;
  let windowDropSource: WindowDropSource | null = null;
  let windowResizeSource: ReturnType<typeof createWindowResizeSource> | null = null;
  let avatarExecutor: AvatarExecutor | null = null;
  let keepOnScreen: KeepOnScreenHandle | null = null;
  // Holds taken before the guard attaches still apply once it does.
  const keepOnScreenPause = createKeepOnScreenPause();
  let disposed = false;
  const handle = {
    noteUserDrag: () => {
      avatarExecutor?.noteUserDrag();
      windowDropSource?.notePickup();
    },
    noteUserDragEnd: () => avatarExecutor?.noteUserDragEnd(),
    getAvatarExecutor: (): AvatarExecutor | null => avatarExecutor,
    adoptSit: (
      windowNumber: number,
      rect: { x: number; y: number },
      charHpx: number,
      origin: "commit" | "adopt",
    ) => windowDropSource?.adoptSit(windowNumber, rect, charHpx, origin),
    armedSit: () => windowDropSource?.armedSit() ?? null,
    suspendSit: () => windowDropSource?.suspendSit() ?? null,
    resumeSit: (edgeLocalYpx: number) => windowDropSource?.resumeSit(edgeLocalYpx),
    abandonSit: () => windowDropSource?.abandonSit(),
    release: () => windowDropSource?.release(),
    setKeepOnScreenPaused: (holder: "travel" | "hold", paused: boolean) =>
      keepOnScreenPause.setPaused(holder, paused),
    resizeSettled: () => windowResizeSource?.settled() ?? Promise.resolve(),
    dispose: () => {
      disposed = true;
      windowDropSource?.stop();
      windowResizeSource?.stop();
      avatarExecutor?.stop();
      keepOnScreen?.dispose();
    },
  };
  if (!isTauri()) return handle;
  void (async () => {
    const { invoke } = await import("@tauri-apps/api/core");
    // Only bind loopback ingress when watcher on. Restart-to-apply:
    // toggling enable/port takes effect on next launch (no live rebind).
    if (!deps.bound && agentNotifySettings.get().enabled) {
      void invoke("start_agent_ingress", { port: agentNotifySettings.get().port }).catch((e) =>
        log.warn("start_agent_ingress_failed", { error: String(e) }),
      );
    }
    const { availableMonitors, getCurrentWindow } = await import("@tauri-apps/api/window");
    const { listen } = await import("@tauri-apps/api/event");
    const { LogicalPosition, LogicalSize, PhysicalPosition } = await import("@tauri-apps/api/dpi");
    windowDropSource = createWindowDropSource({
      bus,
      renderer,
      invoke: (cmd) => invoke(cmd) as Promise<WindowRect[]>,
      // Position setter included: the programmatic placement path moves the window
      // itself, so the drop source owns both halves of the perch geometry.
      getWindow: () => {
        const win = getCurrentWindow();
        return {
          outerPosition: () => win.outerPosition(),
          scaleFactor: () => win.scaleFactor(),
          setPositionLogical: (x, y) => win.setPosition(new LogicalPosition(x, y)),
        };
      },
      listen: listen as never,
      peekActive,
      getPeekConfig,
      getGestureCues,
      onDragMiss: deps.onDragMiss,
      onSettled: deps.onDropSettled,
      onDropped: deps.onDropped,
      onReleased: deps.onDragReleased,
      wasDragging: wasWindowDragging,
      onSitLost: deps.onSitLost,
      sitDown: deps.sitDown,
      windowBounds: (windowNumber) =>
        invoke("window_bounds", { windowNumber }) as Promise<WindowRect | null>,
      listMonitors: async () => (await availableMonitors()).map(toScreenMonitor),
      setGuardPaused: (paused) => keepOnScreenPause.setPaused("perch_follow", paused),
    });
    windowResizeSource = createWindowResizeSource({
      renderer,
      getWindow: () => {
        const win = getCurrentWindow();
        return {
          outerPosition: () => win.outerPosition(),
          outerSize: () => win.outerSize(),
          scaleFactor: () => win.scaleFactor(),
          async setBoundsLogical(pos, size) {
            await win.setSize(new LogicalSize(size.width, size.height));
            await win.setPosition(new LogicalPosition(pos.x, pos.y));
          },
        };
      },
      isLocked: () => deps.isResizeLocked?.() ?? false,
      onApplied: deps.onResizeApplied,
    });
    // Avatar RPC: the loopback ingress bridges `/avatar/*` here, where the state
    // lives and the movement happens. Perch gestures go through the drop source's
    // placement so they share the drag flow's geometry, arming and envelopes.
    avatarExecutor = createAvatarExecutor({
      subscribe: (cb) => onAvatarRpc(cb),
      respond: (id, result) => void respondAvatarRpc(id, result),
      perch: windowDropSource,
      getWindow: () => {
        const win = getCurrentWindow();
        return {
          outerPosition: () => win.outerPosition(),
          outerSize: () => win.outerSize(),
          scaleFactor: () => win.scaleFactor(),
          setPositionLogical: (x, y) => win.setPosition(new LogicalPosition(x, y)),
        };
      },
      listMonitors: async () => (await availableMonitors()).map(toScreenMonitor),
      getFeetOffsetPx: () => renderer.getCharacterAnchor()?.y ?? null,
      getPosture,
      getVrm,
      noteAvatarMoved,
      noteAgentMove,
      onRelocated,
    });
    if (disposed) {
      windowDropSource.stop();
      return;
    }
    await windowDropSource.start();
    if (disposed) {
      windowDropSource.stop();
      return;
    }
    windowResizeSource.start();
    avatarExecutor?.start();
    keepOnScreen = await attachKeepOnScreen(
      {
        outerPosition: () => getCurrentWindow().outerPosition(),
        outerSize: () => getCurrentWindow().outerSize(),
        setPositionPhysical: (x, y) => getCurrentWindow().setPosition(new PhysicalPosition(x, y)),
        onMoved: (cb) => getCurrentWindow().onMoved(() => cb()),
        onResized: (cb) => getCurrentWindow().onResized(() => cb()),
      },
      async () => (await availableMonitors()).map(toScreenMonitor),
      { pause: keepOnScreenPause },
    );
    if (disposed) keepOnScreen.dispose();
  })().catch((err) =>
    log.warn("window_drop_source_start_failed", {
      degrade: true,
      error: String(err),
    }),
  );
  return handle;
}
