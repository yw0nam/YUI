/** Composes the travel frame, the five locomotion loops and the window sources into one handle. */
import { wireClimber } from "../../ambient/locomotion/climb/wire-climb";
import { createDragState, type DragState } from "../../ambient/locomotion/drag/drag-state";
import type { DropOptions } from "../../ambient/locomotion/fall/faller";
import { wireFaller } from "../../ambient/locomotion/fall/wire-fall";
import { createHolds, type HoldOptions } from "../../ambient/locomotion/hold/holds";
import { wirePercher } from "../../ambient/locomotion/perch/wire-perch";
import { createSitter, type Sitter } from "../../ambient/locomotion/sitter";
import { wireTravelFrame } from "../../ambient/locomotion/travel/wire-travel-frame";
import { wireStrollInstantReplyCancel, wireWalker } from "../../ambient/locomotion/walk/wire-walk";
import type { AppConfig } from "../../config/load";
import type { DescendConfig, FallConfig } from "../../config/validators/avatar/types";
import type { StateReader, WindowRect } from "../../contract";
import type { EventBus } from "../../dispatcher/core/event-bus";
import type { Dispatcher } from "../../dispatcher/dispatcher";
import type { AvatarExecutor } from "../../io/bridge/inbox/avatar-executor";
import type { ReadFootprint } from "../../io/window/geometry/footprint";
import type {
  PlacementOptions,
  PlacementRequest,
  PlacementResult,
} from "../../io/window/geometry/perch";
import type {
  DescentEdge,
  ScreenMonitor,
  ScreenWindow,
} from "../../io/window/geometry/screen-geometry";
import type { Travel } from "../../io/window/geometry/travel-frame";
import type { HitTestController } from "../../io/window/pet/hit-test";
import type { Logger } from "../../logger";
import type { Renderer } from "../../renderer";
import type { createAgentNotifySettings } from "../../settings/backend/agent-notify-settings";
import type { FlagSettingsStore } from "../../settings/persisted-store";
import { wireWindowSources } from "./wire-window-sources";

/** With the fall off, a perched stroll never steps off the ledge: nothing would catch her. */
export function fallConfigFor(fall: FallConfig, enabled: boolean): FallConfig {
  return enabled ? fall : { ...fall, step_off_probability: 0 };
}

/** With the fall off, a monitor descent always climbs down: nothing would catch a drop. */
export function descendConfigFor(descend: DescendConfig, enabled: boolean): DescendConfig {
  return enabled ? descend : { ...descend, climb_down_chance: 1 };
}

/**
 * The fall a lost sit starts. A descent still inside its window survey resumes on a stale
 * list and moves the window from under the faller, so the climb lets go before the drop.
 */
export function createSitLossFall(deps: {
  getClimber: () => { cancel(): void } | null;
  faller: { drop(): Promise<void> };
}): () => void {
  return () => {
    deps.getClimber()?.cancel();
    void deps.faller.drop();
  };
}

export function wireLocomotion(deps: {
  bound?: boolean;
  bus: EventBus;
  renderer: Renderer;
  footprint: ReadFootprint;
  getConfig: () => AppConfig;
  dispatcher: Dispatcher;
  hitTest: Pick<HitTestController, "setMoving">;
  peekActive: () => boolean;
  fallSettings: FlagSettingsStore;
  climbSettings: FlagSettingsStore;
  /** Whether she is free for a staging of her own (CharacterAvailability.isFree). */
  isFree: () => boolean;
  /** The launch Entrance owns the boot placement when set, so the faller must not place her. */
  skipInitialPlace?: boolean;
  agentNotifySettings: ReturnType<typeof createAgentNotifySettings>;
  /** Whether an app's windows are hidden while noticing is on. */
  hiddenApp?: (app?: string) => boolean;
  /** The window's StateSnapshot reader, for the avatar RPC state answer. */
  state: Pick<StateReader, "read">;
  onStrollEnd: (bodyReleased: boolean) => void;
  /** The window-geometry wiring, once boot has applied the saved record; absent outside Tauri. */
  windowGeometry?: {
    onResizeApplied(bounds: { x: number; y: number; width: number; height: number }): void;
    onDragReleased(): Promise<void>;
  };
  register: (teardown: () => void) => void;
  log: Logger;
}): {
  walker: {
    walkTo(toX: number, onAccepted?: () => void, holdClip?: boolean): Promise<"arrived" | "lost">;
    isStrolling(): boolean;
    cancel(): void;
  };
  sitter: Sitter;
  dropSource: { noteUserDrag(): void; noteUserDragEnd(): void };
  setDragging(dragging: boolean): void;
  /** The user's drag of her window, until its drop comes to rest. */
  drag: Pick<DragState, "isUnsettled" | "onSettled">;
  /** Cancels the five loops in the order a drag start and an agent move cancel them. */
  cancel(): void;
  /** Settles once a travel ended, a Ctrl+wheel resize in flight landed, and a holder a drag let go has finished letting go. */
  abortTravel(): Promise<void>;
  /**
   * Holds her still while any holder holds her: cancels the loops and keeps a stroll, climb or
   * perch walk from starting; `opts` declares what else the hold does.
   */
  hold(holder: string, on: boolean, opts?: HoldOptions): void;
  /** Whether any holder holds her still. */
  held: () => boolean;
  /** Parks the real window over her position and `end`'s frame, where she then ends. */
  widen(end: { x: number; y: number; width: number; height: number }): Promise<Travel>;
  /** Leaves her seat on a window or in the armchair, as an agent move does. */
  release(): void;
  drop(opts: DropOptions): Promise<void>;
  /** Settles once the real window is wired. */
  ready: Promise<void>;
  /** Whether a travel parks her real window right now. */
  isTravelling(): boolean;
  /** Whether a hold keeps her window geometry, as the Settings visit does on the settings stage. */
  keepsGeometry(): boolean;
  /** Calls `cb` after each holder lets go of her; returns its disposer. */
  onHoldReleased(cb: () => void): () => void;
  /**
   * Calls `cb` when a mover takes her window: an agent move once the holds let go and any travel
   * unparked, a drag at its drop before it settles; the mover waits for it. Returns its disposer.
   */
  onMoverTakesOver(cb: () => Promise<void>): () => void;
  /** The travel frame's window geometry reads, for the tools that capture the screen. */
  frame: {
    frameWindow(): ScreenWindow;
    listMonitors(): Promise<ScreenMonitor[]>;
  };
  /** The avatar RPC executor once the stage created it, null until then. */
  getAvatarExecutor(): AvatarExecutor | null;
  /** The window she is seated on and who owns the seat, or null. */
  armedSit(): { windowNumber: number; origin: "commit" | "adopt" } | null;
  /** Places her on a named window through the drop placement. */
  placeOn(request: PlacementRequest, opts?: PlacementOptions): Promise<PlacementResult>;
} {
  const {
    bus,
    renderer,
    footprint,
    getConfig,
    dispatcher,
    hitTest,
    peekActive,
    fallSettings,
    climbSettings,
    agentNotifySettings,
    state,
    onStrollEnd,
    register,
    log,
  } = deps;

  // Set once the drop source exists — the travel frame pauses its keep-on-screen guard
  // while it parks the window itself.
  let windowSourcesRef: {
    setKeepOnScreenPaused(holder: "travel" | "hold", paused: boolean): void;
  } | null = null;
  const travelFrame = wireTravelFrame({
    renderer,
    setKeepOnScreenPaused: (paused) => windowSourcesRef?.setKeepOnScreenPaused("travel", paused),
    log,
  });
  register(travelFrame.dispose);

  // Ambient walking outranks nothing: a drag, an agent command or an instant reply cancels a
  // stroll at once; an ordinary turn walks on. A hold keeps her still the way a drag does.
  const drag = createDragState();
  const holds = createHolds({
    pauseKeepOnScreen: (paused) => windowSourcesRef?.setKeepOnScreenPaused("hold", paused),
  });
  const held = holds.held;
  const takeoverListeners = new Set<() => Promise<void>>();
  const moverTakesOver = (): Promise<void> =>
    Promise.all([...takeoverListeners].map((cb) => cb())).then(() => {});
  let climberRef: { cancel(): void; descend(edge: DescentEdge): Promise<void> } | null = null;
  const walker = wireWalker({
    bus,
    renderer,
    footprint,
    travelFrame,
    getWalkConfig: () => getConfig().avatar.walk,
    getDescendConfig: () => getConfig().avatar.descend,
    isPeeking: () => peekActive(),
    isDragging: () => drag.isGrabbed() || held(),
    setHitTestMoving: (moving) => hitTest.setMoving(moving),
    onStrollEnd,
    onDescend: (edge) => climberRef?.descend(edge),
    log,
  });
  register(walker.dispose);
  register(wireStrollInstantReplyCancel({ dispatcher, walker }));

  // Set once each loop exists — the drop source and the faller are built before them.
  let percherRef: { cancel(): void; landOn(target: WindowRect): void } | null = null;

  // The seat transitions every seat entry and voluntary exit plays; one body, one sitter.
  const sitter = createSitter({ renderer, footprint });
  sitter.start();
  register(sitter.stop);

  // A character left mid-air drops to the first surface below her; the user outranks it.
  const faller = wireFaller({
    bus,
    renderer,
    footprint,
    travelFrame,
    isEnabled: () => fallSettings.get().enabled,
    getFallConfig: () => getConfig().avatar.fall,
    getFloorTolerancePx: () => getConfig().avatar.walk.floor_tolerance_px,
    getGestureCues: () => getConfig().avatar.gesture_cues,
    setHitTestMoving: (moving) => hitTest.setMoving(moving),
    onWindowLand: (target) => percherRef?.landOn(target),
    holds,
    skipInitialPlace: deps.skipInitialPlace,
    log,
  });
  register(faller.dispose);

  const windowSources = wireWindowSources({
    bound: deps.bound,
    bus,
    renderer,
    footprint,
    floorTolerancePx: () => getConfig().avatar.walk.floor_tolerance_px,
    peekActive: () => peekActive(),
    getPeekConfig: () => getConfig().avatar.peek,
    getGestureCues: () => getConfig().avatar.gesture_cues,
    hiddenApp: deps.hiddenApp,
    agentNotifySettings,
    state,
    noteAvatarMoved: () => dispatcher.noteAvatarMoved(),
    noteAgentMove: () => {
      renderer.cutArmchair();
      walker.cancel();
      faller.cancel();
      climberRef?.cancel();
      percherRef?.cancel();
      sitter.cancel();
      const holdsLetGo = holds.abort("agent");
      // A cancelled climb or stroll may still be unparking its travel.
      return Promise.all([holdsLetGo, travelFrame.abort()]).then(moverTakesOver);
    },
    onDragMiss: () => faller.drop({ landOnSeam: true, byUser: true }),
    onDropSettled: drag.settled,
    onRelocated: () => faller.drop({ landOnSeam: true }),
    onSitLost: createSitLossFall({ getClimber: () => climberRef, faller }),
    sitDown: () => sitter.sitDown(null),
    onResizeApplied: (bounds) => {
      if (!holds.keepsGeometry()) deps.windowGeometry?.onResizeApplied(bounds);
    },
    onDropped: moverTakesOver,
    onDragReleased: async () => {
      await deps.windowGeometry?.onDragReleased();
    },
    isResizeLocked: () => travelFrame.travel.current() !== null || holds.keepsGeometry(),
    log,
  });
  windowSourcesRef = windowSources;
  register(windowSources.dispose);

  const percher = wirePercher({
    bus,
    renderer,
    footprint,
    getPerchWalkConfig: () => getConfig().avatar.perch_walk,
    getJumpConfig: () => getConfig().avatar.jump,
    getFallConfig: () => fallConfigFor(getConfig().avatar.fall, fallSettings.get().enabled),
    isBusy: () => !deps.isFree(),
    walker,
    sitter,
    dropSource: windowSources,
    onHostLost: () => faller.drop(),
    // A jump that loses its target leaves her mid-air, the same as a lost host does.
    onTargetLost: () => faller.drop(),
    // She walked past the edge on purpose; the drop is what she walked off for.
    onStepOff: () => faller.drop(),
    setHitTestMoving: (moving) => hitTest.setMoving(moving),
    log,
  });
  percherRef = percher;
  register(percher.dispose);

  // Ambient climbing: a wall now and then, a sit on top, then back down to the floor.
  const climber = wireClimber({
    bus,
    renderer,
    footprint,
    travelFrame,
    getClimbConfig: () => getConfig().avatar.climb,
    getDescendConfig: () =>
      descendConfigFor(getConfig().avatar.descend, fallSettings.get().enabled),
    getFallConfig: () => getConfig().avatar.fall,
    getWalkConfig: () => getConfig().avatar.walk,
    isPeeking: () => peekActive(),
    isDragging: () => drag.isGrabbed() || held(),
    isBusy: () => !deps.isFree(),
    walker,
    faller,
    sitter,
    dropSource: windowSources,
    setHitTestMoving: (moving) => hitTest.setMoving(moving),
    log,
  });
  climberRef = climber;
  climber.setEnabled(climbSettings.get().enabled);
  register(climbSettings.subscribe((state) => climber.setEnabled(state.enabled)));
  register(climber.dispose);

  const cancel = (by?: "hold"): void => {
    walker.cancel();
    faller.cancel(by);
    climber.cancel();
    percher.cancel();
    sitter.cancel();
  };

  return {
    walker,
    sitter,
    dropSource: windowSources,
    setDragging(next) {
      drag.set(next);
      if (next) void holds.abort("drag");
    },
    drag,
    cancel: () => cancel(),
    async abortTravel() {
      await Promise.all([travelFrame.abort(), windowSources.resizeSettled()]);
      await holds.lettingGo();
    },
    hold(holder, on, opts) {
      if (!on) {
        holds.release(holder);
        return;
      }
      cancel("hold");
      holds.take(holder, opts);
    },
    held,
    widen: (end) =>
      travelFrame.travel.begin({ x: end.x, y: end.y }, [], {
        width: end.width,
        height: end.height,
      }),
    frame: {
      frameWindow: travelFrame.frameWindow,
      listMonitors: travelFrame.listMonitors,
    },
    release() {
      renderer.cutArmchair();
      windowSources.release();
    },
    drop: (opts) => faller.drop(opts),
    ready: travelFrame.ready,
    isTravelling: () => travelFrame.travel.current() !== null,
    keepsGeometry: holds.keepsGeometry,
    onHoldReleased: holds.onReleased,
    onMoverTakesOver(cb) {
      takeoverListeners.add(cb);
      return () => takeoverListeners.delete(cb);
    },
    getAvatarExecutor: () => windowSources.getAvatarExecutor(),
    armedSit: () => windowSources.armedSit(),
    placeOn: (request, opts) => windowSources.placeOn(request, opts),
  };
}
