/**
 * settings-visit — one settings window's session on its pet window. On the window's first stage spot
 * she leaves her desktop spot, travels onto the stage spot and docks: as a native child where the shell links one,
 * else by following each later stage spot herself, then plays one entry clip of the Entry set of her Mood in
 * force. On the stage her window is the stage spot, framed by the renderer's stage framing (her
 * height alone, head-on, no wheel zoom), her feet on its bottom edge, and follows every stage spot the
 * settings window sends. A null stage spot or the close sends her home at her desktop size and framing.
 * She is picked up and carried on her own monitor, her size and framing easing with her, vanishes
 * and lands across monitors or over a long way, and fades under reduced motion; hidden, her size
 * and framing change at once.
 * An edge entry plays with her hips pinned beyond her window's right edge (the stage peek pin).
 *
 * Whoever moves her owns her: a drag or an agent move ends the session where she is dropped, and
 * the window's later stage spots are ignored until it minimises or closes; a drag or agent command
 * running at the open keeps her where she is the same way. Taken off the stage, she gets her
 * desktop size back, bottom-centre, before the mover goes on: at a drag's drop, before an agent's
 * move. Her home and that opt-out sit in session storage, so a reload of her window finds the open
 * session again.
 *
 * A fresh visit while her Mood is angry stays on her desktop and hands the open to `onAngryStay`;
 * a reload on the stage docks again as any visit.
 */

import type { HoldOptions } from "../../../ambient/locomotion/hold/holds";
import type { StageConfig } from "../../../config/validators/avatar/types";
import type { Place } from "../../../contract";
import type { StageSpot } from "../../../io/bridge/settings-bridge";
import {
  clampToWorkArea,
  floorPx,
  monitorAtLogical,
  type ScreenMonitor,
  type ScreenWindow,
} from "../../../io/window/geometry/screen-geometry";
import type { Travel } from "../../../io/window/geometry/travel-frame";
import { latestOnly } from "../../../io/window/latest-only";
import { createLogger } from "../../../logger";
import type { MotionClaim, Renderer } from "../../../renderer";
import { pickEntry } from "./entry-pick";
import {
  bottomCentred,
  differs,
  easedFrame,
  type Frame,
  type Size,
  stageSpotFrame,
} from "./stage-frame";
import { createStagePin } from "./stage-pin";

const log = createLogger("settings-visit");

const DRAG_MOTION_ID = "drag";

/** Slow at the start, faster through the middle, slow again on arrival. */
const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

type Point = { x: number; y: number };

/** What a reload of her window keeps: where she goes home to, or that she stays this session. */
type SessionRecord = { home: Frame } | { stays: true };

export interface SettingsVisitDeps {
  /** The settings window's label, which keys what `storage` keeps. */
  settingsLabel: string;
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  /** A user drag or an agent command holds her. */
  isBusy(): boolean;
  peek: { active(): boolean; exit(): Promise<void> };
  locomotion: {
    hold(holder: "settings-visit", on: boolean, opts?: HoldOptions): void;
    abortTravel(): Promise<void>;
    widen(end: Frame): Promise<Travel>;
    release(): void;
    drop(opts: { landOnSeam: true }): Promise<void>;
    /** Whether a travel parks her real window, as a stroll or climb does. */
    isTravelling(): boolean;
    frame: { frameWindow(): ScreenWindow; listMonitors(): Promise<ScreenMonitor[]> };
  };
  renderer: Pick<
    Renderer,
    | "onTick"
    | "playMotion"
    | "getCurrentMotion"
    | "getCurrentMotionTime"
    | "setPeekTarget"
    | "getPerchProbe"
    | "getFrameFit"
    | "setStageFraming"
    | "vanish"
    | "appear"
    | "land"
  >;
  hitTest: { setMoving(moving: boolean): void };
  /** Her feet anchor in her window's client CSS px, or null when no VRM is loaded. */
  characterAnchor(): { x: number; y: number } | null;
  /** Links her window into the settings window; resolves whether a native link is in effect. */
  dock: { attach(): Promise<boolean>; detach(): Promise<void> };
  /** Windows: frames her in the settings window's physical px; resolves false when she is already there. */
  placeAtScale?: (frame: Frame, scale: number) => Promise<boolean>;
  /** Settles once her page is `width` × `height` and the renderer has refit to it, or after a second. */
  refitTo(width: number, height: number): Promise<void>;
  reducedMotion(): boolean;
  /** The travel and entry tuning, read at use. */
  stage(): StageConfig;
  /** Her Mood in force: the emotion id, or neutral when none. */
  mood(): string;
  /** A fresh visit while her Mood is angry stays on the desktop and hands the open to this. */
  onAngryStay(): void | Promise<void>;
  /** A draw in [0, 1) for the entry pick. */
  random(): number;
}

export function createSettingsVisit(deps: SettingsVisitDeps): {
  /** A settings window's stage spot: starts her session or moves her with it; null ends it. */
  onStage(stageSpot: StageSpot | null): Promise<void>;
  /** The settings window closes or minimises: she goes home. */
  goHome(): Promise<void>;
  /** Places her on the latest stage spot again, after another holder let go of her. */
  place(): Promise<void>;
  /** A mover took her window: a desktop size she is owed comes back, bottom-centre where she is. */
  restoreSize(): Promise<void>;
  /** Where she is for the snapshot: on the Settings stage while this window's visit runs, else desktop. */
  placeOf(): Place;
} {
  const { locomotion, renderer } = deps;
  const key = `yui.settings-visit.${deps.settingsLabel}`;
  let session: "none" | "staying" | "on-stage" = "none";
  let stageSpot: StageSpot | null = null;
  // Her frame where she left her desktop spot, her desktop size.
  let home: Frame | null = null;
  let docked: { native: boolean } | null = null;
  // Each move gets a new id; a move owns her while `move` is still its id.
  let move = 0;
  // The trip home in progress, until she is home and dropped.
  let homeTrip: Promise<void> | null = null;
  // Bumped when a pending angry handover is cancelled by a close or a takeover.
  let angryHandover = 0;
  let stopTick: (() => void) | null = null;
  // A vanish left her canvas invisible, and no land or appear has shown her since.
  let hidden = false;
  // Her `drag` clip, while it is the Settings visit's own pickup and nothing has replaced it.
  let dragClaim: MotionClaim | null = null;
  // Her last submitted place write; whoever takes her next waits for it to land.
  let placed: Promise<unknown> = Promise.resolve();
  // The stage framing she was last set to: 0 her own, 1 the stage's.
  let framing = 0;
  // The desktop size a mover that took her off the stage gives back, once her last write landed.
  let owed: Promise<Size | null> = Promise.resolve(null);
  // Each Entry set's last played clip, for this window's memory only.
  const lastClips = new Map<string, string>();
  const pin = createStagePin({
    renderer,
    reducedMotion: deps.reducedMotion,
    releaseMs: () => deps.stage().edge_release_ms,
  });

  /** Stops whatever move runs and returns the id of the one that takes over. */
  const takeOver = (): number => {
    stopTick?.();
    move += 1;
    return move;
  };

  function load(): SessionRecord | null {
    try {
      return JSON.parse(deps.storage.getItem(key) ?? "null") as SessionRecord | null;
    } catch {
      return null;
    }
  }
  function store(value: SessionRecord | null): void {
    try {
      if (value) deps.storage.setItem(key, JSON.stringify(value));
      else deps.storage.removeItem(key);
    } catch (err) {
      log.warn("settings_visit_store_failed", { error: String(err) });
    }
  }

  async function readWindowFrame(): Promise<{
    at: Point;
    size: { width: number; height: number };
  }> {
    const f = await locomotion.frame.frameWindow().frame();
    return { at: { x: f.x, y: f.y }, size: { width: f.width, height: f.height } };
  }

  /** How far down a window of `size` her feet stand at stage framing `framingAmount`, else its bottom. */
  const feetShare = (size: Size, framingAmount: number): number =>
    renderer.getFrameFit(size.width, size.height, framingAmount)?.feetShare ?? 1;

  /** Sets her stage framing to `framingAmount` when it is not there already. */
  function frameStage(framingAmount: number): void {
    if (framingAmount === framing) return;
    framing = framingAmount;
    renderer.setStageFraming(framingAmount);
  }

  /** Sets her window's frame `f` in one call. */
  const writeFrame = (win: ScreenWindow, f: Frame): Promise<void> => win.setFrame(f);

  /** How much larger her window `to` at stage framing `framingAmount` draws her than she is drawn now. */
  const drawnScale = (to: Frame, framingAmount: number): number =>
    renderer.getFrameFit(to.width, to.height, framingAmount)?.scale ?? 1;

  /** Shows her canvas again when a vanish left it invisible. */
  function show(): void {
    if (!hidden) return;
    hidden = false;
    void renderer.appear();
  }

  /** Runs `frame` with the elapsed ms on each tick until it returns true or a takeover stops it. */
  function tickUntil(frame: (elapsedMs: number) => boolean): Promise<void> {
    return new Promise<void>((resolve) => {
      let elapsedMs = 0;
      let off = (): void => {};
      stopTick = () => {
        off();
        stopTick = null;
        resolve();
      };
      off = renderer.onTick(({ dt }) => {
        elapsedMs += dt * 1000;
        if (frame(elapsedMs)) stopTick?.();
      });
    });
  }

  /** She is picked up and held still; no VRM ticks the clock, so none holds her. */
  async function pickUp(): Promise<void> {
    dragClaim = renderer.playMotion({ id: DRAG_MOTION_ID });
    const holdMs = deps.characterAnchor() ? deps.stage().pickup_hold_ms : 0;
    if (holdMs > 0) await tickUntil((elapsedMs) => elapsedMs >= holdMs);
  }

  /** Moves her window to `to` at stage framing `framingAmount`: a carry, else a vanish across monitors or a long way, else a fade. */
  async function travel(id: number, to: Frame, framingAmount: number): Promise<void> {
    try {
      const [{ at: from, size }, monitors] = await Promise.all([
        readWindowFrame(),
        locomotion.frame.listMonitors(),
      ]);
      if (id !== move) return;
      const distance = Math.hypot(to.x - from.x, to.y - from.y);
      const win = locomotion.frame.frameWindow();
      if (distance < 1) {
        pin.arm(to.width, drawnScale(to, framingAmount));
        frameStage(framingAmount);
        return writeFrame(win, to);
      }
      const stage = deps.stage();
      const on = monitorAtLogical(monitors, from.x + size.width / 2, from.y + size.height / 2);
      const crosses =
        !on || monitorAtLogical(monitors, to.x + to.width / 2, to.y + to.height / 2) !== on;
      const reduced = deps.reducedMotion();
      if (!reduced && !crosses && distance <= stage.carry_full_pt) {
        // A carry that took over mid-vanish shows her before she sets off.
        show();
        return carryOver(
          id,
          { ...from, ...size },
          to,
          framingAmount,
          stage.carry_ms + stage.carry_extra_ms * (distance / stage.carry_full_pt),
        );
      }
      const mode = reduced ? "fade" : "vanish";
      const startedMs = performance.now();
      deps.hitTest.setMoving(true);
      if (mode === "vanish") await pickUp();
      if (id !== move) return;
      hidden = true;
      await renderer.vanish();
      if (id !== move) return;
      pin.arm(to.width, drawnScale(to, framingAmount));
      frameStage(framingAmount);
      await writeFrame(win, to);
      // Her feet are read from the renderer's fit to the new frame.
      await deps.refitTo(to.width, to.height);
      if (id !== move) return;
      hidden = false;
      const feet = deps.characterAnchor();
      await (mode === "vanish" && feet ? renderer.land(feet) : renderer.appear());
      log.info("settings_visit_move", {
        mode,
        from,
        to,
        ms: Math.round(performance.now() - startedMs),
      });
    } finally {
      // Only the move that still owns her shows her canvas and ends her hit-test move.
      if (id === move) {
        show();
        deps.hitTest.setMoving(false);
      }
    }
  }

  /** Carries her window to `to` over the parked travel frame, size, framing `framingAmount` and feet eased with her; she arrives still in `drag`. */
  async function carryOver(
    id: number,
    from: Frame,
    to: Frame,
    framingAmount: number,
    durationMs: number,
  ): Promise<void> {
    const parked = await locomotion.widen(to);
    if (id !== move) {
      await parked.end();
      return;
    }
    deps.hitTest.setMoving(true);
    await pickUp();
    if (id !== move) {
      await parked.end();
      return;
    }
    pin.arm(from.width, 1, durationMs);
    const fromK = framing;
    const fromFeet = from.y + feetShare(from, fromK) * from.height;
    const toFeet = to.y + feetShare(to, framingAmount) * to.height;
    const startedMs = performance.now();
    let frames = 0;
    await tickUntil((elapsedMs) => {
      frames += 1;
      const p = easeInOutCubic(Math.min(1, elapsedMs / durationMs));
      const eased = easedFrame(from, to, p);
      const kAt = fromK + (framingAmount - fromK) * p;
      const feet = fromFeet + (toFeet - fromFeet) * p;
      const at = { ...eased, y: Math.round(feet - feetShare(eased, kAt) * eased.height) };
      frameStage(kAt);
      void writeFrame(parked.win, at).catch((err) =>
        log.warn("settings_visit_move_failed", { error: String(err) }),
      );
      // The view takes the frame at once, so the pin aims in it.
      pin.reaim(at.width, 1);
      return elapsedMs >= durationMs;
    });
    // Wall time against the curve's time shows a carry the renderer paused (a hidden document).
    log.info("settings_visit_move", {
      mode: "carry",
      from,
      to,
      ms: Math.round(durationMs),
      wallMs: Math.round(performance.now() - startedMs),
      frames,
    });
    await parked.end();
  }

  /** Sets her down into `motion`, ending the Settings visit's pickup. */
  function setDown(motion: { id: string } | null): MotionClaim | null {
    dragClaim = null;
    return renderer.playMotion(motion);
  }

  /** Stops her move and lets her go: no dock, no home, no hold, no pin; `idle` sets down her pickup. */
  function letGo(idle: boolean): void {
    angryHandover += 1;
    takeOver();
    pin.snap();
    if (idle) dragClaim?.release();
    dragClaim = null;
    docked = null;
    home = null;
    locomotion.hold("settings-visit", false);
    deps.hitTest.setMoving(false);
    show();
  }

  /** A drag or an agent move took her: she stays, this window's session lets her go, and owes her size back. */
  function yieldToMover(by: "agent" | "drag"): Promise<void> {
    const wasDocked = docked;
    const spot = home;
    if (session === "on-stage") {
      session = "staying";
      store({ stays: true });
    }
    // A user drag plays its own drag motion.
    letGo(by !== "drag");
    log.info("settings_visit_taken");
    const detached = wasDocked?.native
      ? deps.dock.detach().catch((err) => log.warn("dock_detach_failed", { error: String(err) }))
      : null;
    const landed = Promise.all([placed, detached]).then(() => {});
    if (spot) owed = landed.then(() => ({ width: spot.width, height: spot.height }));
    return landed;
  }

  async function restoreSize(): Promise<void> {
    const pending = owed;
    owed = Promise.resolve(null);
    const to = await pending;
    if (!to) return;
    try {
      const { at, size } = await readWindowFrame();
      const frame = bottomCentred({ ...at, ...size }, to);
      if (!differs(frame, { ...at, ...size })) return;
      await writeFrame(locomotion.frame.frameWindow(), frame);
      frameStage(0);
      await deps.refitTo(to.width, to.height);
      log.info("settings_visit_size_restored", { frame });
    } catch (err) {
      log.warn("settings_visit_restore_failed", { error: String(err) });
    } finally {
      // Off the stage she is at her own framing, whatever became of the write.
      frameStage(0);
    }
  }

  /** Calls onAngryStay; a refusal never fails the visit. */
  function callOnAngryStay(): void {
    const fail = (err: unknown): void =>
      log.warn("settings_visit_angry_stay_failed", { error: String(err) });
    try {
      void Promise.resolve(deps.onAngryStay()).catch(fail);
    } catch (err) {
      fail(err);
    }
  }

  /** Hands an angry Settings open over now, or once a trip home in progress has ended. */
  function requestAngryStay(): void {
    const ticket = ++angryHandover;
    const trip = homeTrip;
    if (trip === null) {
      callOnAngryStay();
      return;
    }
    // The trip home ends with setDown(null) and drop, which would cut a kick short.
    void trip.then(
      () => {
        if (ticket === angryHandover) callOnAngryStay();
      },
      () => {},
    );
  }

  async function start(spot: StageSpot): Promise<void> {
    const stored = load();
    if (stored && "stays" in stored) {
      session = "staying";
      return;
    }
    /** She stays on the desktop for this window's session. */
    const stay = (): void => {
      session = "staying";
      store({ stays: true });
      log.info("settings_visit_stayed");
    };
    if (deps.isBusy()) return stay();
    const mood = deps.mood();
    // A fresh angry visit stays on the desktop; a reload on the stage docks again as any visit.
    if (!stored && mood === "angry") {
      stay();
      requestAngryStay();
      return;
    }
    const stage = deps.stage();
    session = "on-stage";
    const id = takeOver();
    // Whoever moves her owns her; on the stage her bounds are the stage spot's, not her desktop spot's.
    locomotion.hold("settings-visit", true, {
      onAbort: yieldToMover,
      endsOnDrag: true,
      keepsGeometry: true,
      pausesKeepOnScreen: true,
    });
    if (deps.peek.active()) await deps.peek.exit();
    await locomotion.abortTravel();
    locomotion.release();
    if (id !== move) return;
    const { at, size } = await readWindowFrame();
    if (id !== move) return;
    const target = stageSpotFrame(spot, feetShare(spot, 1));
    let entry: { set: string; clip: string } | null = null;
    if (stored && "home" in stored) {
      home = stored.home;
      frameStage(1);
      await writeFrame(locomotion.frame.frameWindow(), target);
    } else {
      // A trip home that this window interrupted keeps the desktop spot and size she left from.
      home ??= { ...at, ...size };
      store({ home });
      entry = pickEntry(stage.entry_sets, mood, lastClips, deps.random);
      pin.plan((entry && stage.edge_entries[entry.clip]) ?? null);
      await travel(id, target, 1);
    }
    if (id !== move) return;
    let native = false;
    try {
      native = await deps.dock.attach();
    } catch (err) {
      log.warn("dock_attach_failed", { error: String(err) });
    }
    if (id !== move) {
      if (native) await deps.dock.detach();
      return;
    }
    docked = { native };
    log.info("settings_visit_docked", {
      native,
      stageSpot: spot,
      feet: deps.characterAnchor()?.y ?? null,
      frame: target,
    });
    if (entry) {
      const entryClaim = setDown({ id: entry.clip });
      lastClips.set(entry.set, entry.clip);
      pin.watch(entryClaim);
    }
    await place();
  }

  async function placeOnce(): Promise<void> {
    const spot = stageSpot;
    // A parked frame is not her window's own rect; the newest stage spot waits for the next place.
    if (!spot || !docked || locomotion.isTravelling()) return;
    const win = locomotion.frame.frameWindow();
    const target = stageSpotFrame(spot, feetShare(spot, 1));
    // Windows: the whole frame in the settings window's scale.
    if (!docked.native && deps.placeAtScale) {
      const write = deps.placeAtScale(target, spot.scale);
      placed = write.then(
        () => {},
        () => {},
      );
      pin.reaim(target.width, drawnScale(target, 1));
      if (await write) {
        log.info("settings_visit_placed", { stageSpot: spot, frame: target, px: true });
      }
      return;
    }
    const { at, size } = await readWindowFrame();
    if (!docked) return;
    pin.reaim(target.width, drawnScale(target, 1));
    if (!differs(target, { ...at, ...size })) return;
    log.info("settings_visit_placed", { stageSpot: spot, frame: target });
    const write = writeFrame(win, target);
    placed = write.catch(() => {});
    await write;
  }

  const placeLatest = latestOnly(placeOnce);
  const place = (): Promise<void> =>
    placeLatest().catch((err) => log.warn("settings_visit_place_failed", { error: String(err) }));

  /** Her home spot at her desktop size, or the nearest monitor's floor when no monitor holds its centre any more. */
  async function homeOrFloor(spot: Frame): Promise<Frame> {
    const monitors = await locomotion.frame.listMonitors();
    // Judged by the frame she left, so a size she took on the stage cannot move her desktop spot off-screen.
    const centre = { x: spot.x + spot.width / 2, y: spot.y + spot.height / 2 };
    if (monitors.length === 0 || monitorAtLogical(monitors, centre.x, centre.y)) return spot;
    const gap = (m: ScreenMonitor): number => {
      const work = m.workArea;
      const dx = Math.max(work.x - centre.x, 0, centre.x - (work.x + work.width));
      const dy = Math.max(work.y - centre.y, 0, centre.y - (work.y + work.height));
      return dx * dx + dy * dy;
    };
    const nearest = monitors.reduce((a, b) => (gap(b) < gap(a) ? b : a));
    const work = nearest.workArea;
    log.info("settings_visit_home_gone", { spot });
    return {
      x: Math.round(clampToWorkArea(spot.x, 0, spot.width, 0, work.x, 0, work.width, 0).x),
      y: Math.round(floorPx(nearest) - feetShare(spot, 0) * spot.height),
      width: spot.width,
      height: spot.height,
    };
  }

  /** Ends any pending angry handover and tracks a trip home from the stage until she is dropped. */
  function goHome(): Promise<void> {
    angryHandover += 1;
    const fromStage = session === "on-stage";
    const trip = tripHome();
    if (fromStage) {
      homeTrip = trip;
      const settle = (): void => {
        if (homeTrip === trip) homeTrip = null;
      };
      void trip.then(settle, settle);
    }
    return trip;
  }

  async function tripHome(): Promise<void> {
    const was = session;
    session = "none";
    store(null);
    if (was !== "on-stage") return;
    const id = takeOver();
    pin.snap();
    const wasDocked = docked;
    docked = null;
    let arrived = false;
    try {
      try {
        if (wasDocked?.native) await deps.dock.detach();
      } catch (err) {
        log.warn("dock_detach_failed", { error: String(err) });
      }
      await locomotion.abortTravel();
      await placed;
      // A start still leaving her desktop spot has no home yet: she lets go where she is.
      const spot = home;
      if (id === move && spot) {
        await travel(id, await homeOrFloor(spot), 0);
        arrived = id === move;
      }
    } finally {
      // Whatever ended the trip home lets her go, unless a new move took her over.
      if (id === move) {
        home = null;
        locomotion.hold("settings-visit", false);
      }
    }
    if (!arrived) return;
    log.info("settings_visit_home");
    setDown(null);
    await locomotion.drop({ landOnSeam: true });
  }

  /** A failed start or trip home lets her go where she is, and the next stage spot starts afresh, unless a move took her over. */
  async function releaseOnFailure(step: Promise<void>): Promise<void> {
    const id = move;
    try {
      await step;
    } catch (err) {
      // A mover or a newer move took her over; her session is that move's to settle.
      if (id !== move) throw err;
      session = "none";
      store(null);
      letGo(true);
      frameStage(0);
      throw err;
    }
  }

  return {
    async onStage(next) {
      if (next === null) return releaseOnFailure(goHome());
      stageSpot = next;
      if (session === "none") return releaseOnFailure(start(next));
      if (session === "on-stage") return place();
    },
    goHome: () => releaseOnFailure(goHome()),
    place,
    restoreSize,
    placeOf: () => (session === "on-stage" ? "settings_stage" : "desktop"),
  };
}
