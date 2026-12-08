/**
 * avatar-executor — answers the bridged avatar RPCs from live client state.
 *
 * Execution only, no judgment: the executor never decides where the character
 * should be. It reports what the client knows (window position, posture, VRM) and
 * forwards the verb it was handed — perch gestures go to the perch source's
 * programmatic placement, which shares the drag flow's geometry and arming.
 *
 * One command runs at a time (a second is `busy`). A user drag wins outright: it
 * aborts the running command and refuses new ones as `interrupted` until the drag
 * ends, since the user is holding the avatar. Queries are never gated.
 *
 * All OS seams (Tauri window, monitors, placement) are injected so the module is
 * unit-testable without the Tauri runtime.
 */

import type { Posture } from "../../../contract";
import { createLogger } from "../../../logger";
import type { Footprint, ReadFootprint } from "../../window/geometry/footprint";
import type {
  PerchTargets,
  PlacementOptions,
  PlacementRequest,
  PlacementResult,
} from "../../window/geometry/perch";
import {
  clampToFloorSegments,
  floorPx,
  floorSegments,
  monitorAtLogical,
  monitorUnderFeet,
  type ScreenMonitor,
  type ScreenWindow,
} from "../../window/geometry/screen-geometry";
import type {
  AvatarCommand,
  AvatarCommandResult,
  AvatarFailure,
  AvatarPerchTargets,
  AvatarPosition,
  AvatarRpcRequest,
  AvatarSpot,
  AvatarState,
} from "./avatar-rpc";

const log = createLogger("avatar-executor");

/** Inset from the work-area edges for the left/right/top spots (screen points). */
const EDGE_MARGIN_PX = 24;

export interface AvatarExecutorDeps {
  /** Subscribe to bridged requests (the `avatar-rpc` channel). */
  subscribe(cb: (req: AvatarRpcRequest) => void): () => void;
  /** Answer one request by id. */
  respond(id: string, result: unknown): void;
  /** The perch candidate model + the placement/release flow. */
  perch: {
    placeOn(request: PlacementRequest, opts?: PlacementOptions): Promise<PlacementResult>;
    perchTargets(): Promise<PerchTargets>;
    release(): void;
  };
  getWindow(): Pick<ScreenWindow, "frame" | "moveTo">;
  listMonitors(): Promise<ScreenMonitor[]>;
  /** Where she is on screen, or null when no VRM is loaded. */
  footprint: ReadFootprint;
  /** How far her feet may sit from a floor and still stand on it (walk.floor_tolerance_px). */
  floorTolerancePx(): number;
  getPosture(): Posture;
  getVrm(): { id: string; label: string } | null;
  /** Record that the avatar just relocated on its own — a successful move_to restamps posture. */
  noteAvatarMoved(): void;
  /** A successful move_to or a stand can leave the window mid-air — start the fall, fire-and-forget. */
  onRelocated: () => Promise<void>;
  /** An agent command is about to move the avatar — ambient motion yields to it. Its
   *  return value, when a promise, resolves once a travel that motion parked has settled. */
  noteAgentMove(): void | Promise<void>;
}

export interface AvatarExecutor {
  /** Subscribe to the request channel. Idempotent. */
  start(): void;
  /** Unsubscribe. */
  stop(): void;
  /** Runs one agent command — the same flow the bridged RPC `command` takes. A command whose
   *  required field is absent or invalid answers `{ error: "missing field <name>" }` or
   *  `{ error: "invalid field <name>" }` instead of a verdict. */
  command(params: unknown): Promise<AvatarCommandResult | AvatarCommandParse>;
  /** The body-state query the bridged RPC `state` answers. */
  state(): Promise<AvatarState>;
  /** The perch-candidates query the bridged RPC `perch_targets` answers. */
  perchTargets(): Promise<AvatarPerchTargets>;
  /**
   * A user drag beats the agent: abort the running command and refuse further ones
   * until {@link AvatarExecutor.noteUserDragEnd} — the user owns the avatar meanwhile.
   */
  noteUserDrag(): void;
  /** The user let go; agent commands are accepted again. */
  noteUserDragEnd(): void;
  /** Whether a command is running or the user is dragging, so a new command would be refused. */
  isBusy(): boolean;
}

/** A command whose required field is absent or invalid, named so the tool layer can answer `error: missing field <name>` or `error: invalid field <name>`. */
export interface AvatarCommandParse {
  error: string;
}

function fail(reason: AvatarFailure): AvatarCommandResult {
  return { ok: false, reason };
}

function fieldError(name: string, value: unknown): string {
  return `${value === undefined ? "missing" : "invalid"} field ${name}`;
}

/** Narrow a bridged `command` payload. The field name rides back so the tool layer can name it; every parse failure stays `unsupported` on the RPC path. */
function parseCommand(params: unknown): AvatarCommand | AvatarCommandParse | null {
  if (params === null || typeof params !== "object") return null;
  const p = params as Record<string, unknown>;
  switch (p.action) {
    case "sit_on_window": {
      // An empty app name would match every window, so it counts as absent.
      const app = typeof p.app === "string" ? p.app.trim() : "";
      if (app.length > 0) return { action: "sit_on_window", app };
      return { error: typeof p.app === "string" ? "missing field app" : fieldError("app", p.app) };
    }
    case "peek":
      if (p.side === "left" || p.side === "right") return { action: "peek", side: p.side };
      return { error: fieldError("side", p.side) };
    case "move_to": {
      const spots: AvatarSpot[] = [
        "center",
        "top-left",
        "top-right",
        "bottom-left",
        "bottom-right",
      ];
      if (!spots.includes(p.spot as AvatarSpot)) return { error: fieldError("spot", p.spot) };
      const monitor = typeof p.monitor === "number" ? p.monitor : undefined;
      return {
        action: "move_to",
        spot: p.spot as AvatarSpot,
        ...(monitor === undefined ? {} : { monitor }),
      };
    }
    case "stand":
      return { action: "stand" };
    default:
      return null;
  }
}

/** Index of the monitor whose bounds contain the point, or null. */
function monitorIndexAt(monitors: ScreenMonitor[], x: number, y: number): number | null {
  const monitor = monitorAtLogical(monitors, x, y);
  return monitor === null ? null : monitors.indexOf(monitor);
}

/** Index of the monitor under her feet, else of the one holding the window's origin, or null. */
function monitorIndexOf(
  monitors: ScreenMonitor[],
  frame: { x: number; y: number },
  footprint: Footprint | null,
  tolerancePx: number,
): number | null {
  const byFeet = footprint ? monitorUnderFeet(monitors, footprint.feet, tolerancePx) : null;
  return byFeet ? monitors.indexOf(byFeet) : monitorIndexAt(monitors, frame.x, frame.y);
}

/**
 * Screen-point origin that puts `frame` at `spot` of `monitor`'s work area. With a
 * footprint, left/right inset her body box (top keeps the window edge so her hair stays
 * below the menu bar) and bottom rests her feet on the work-area floor; without one, the
 * window box itself lands there. Bottom x is pulled into the nearest floor segment.
 */
function spotOrigin(
  monitors: ScreenMonitor[],
  monitor: ScreenMonitor,
  frame: { x: number; y: number; width: number; height: number },
  spot: AvatarSpot,
  footprint: Footprint | null,
): { x: number; y: number } {
  const wa = monitor.workArea;
  const bodyLeft = footprint ? footprint.box.x - frame.x : 0;
  const bodyWidth = footprint ? footprint.box.width : frame.width;
  const feetY = footprint ? footprint.feet.y - frame.y : null;
  const left = wa.x + EDGE_MARGIN_PX - bodyLeft;
  const right = wa.x + wa.width - EDGE_MARGIN_PX - bodyLeft - bodyWidth;
  const top = wa.y + EDGE_MARGIN_PX;
  const bottom = feetY === null ? wa.y + wa.height - frame.height : floorPx(monitor) - feetY;
  const onFloor = (x: number): number => {
    if (feetY === null) return x;
    const hangPx = frame.height - feetY;
    return clampToFloorSegments(
      floorSegments(monitors, monitor, { left: bodyLeft, width: bodyWidth }, frame.width, hangPx),
      x,
    );
  };
  switch (spot) {
    case "top-left":
      return { x: left, y: top };
    case "top-right":
      return { x: right, y: top };
    case "bottom-left":
      return { x: onFloor(left), y: bottom };
    case "bottom-right":
      return { x: onFloor(right), y: bottom };
    default:
      return {
        x: wa.x + (wa.width - frame.width) / 2,
        y: wa.y + (wa.height - frame.height) / 2,
      };
  }
}

const OWNED_METHODS: ReadonlySet<string> = new Set(["state", "perch_targets", "command"]);

export function createAvatarExecutor(deps: AvatarExecutorDeps): AvatarExecutor {
  const { perch, getWindow, listMonitors, getPosture, getVrm, noteAvatarMoved } = deps;

  let unsubscribe: (() => void) | undefined;
  let moving = false;
  let interrupted = false;
  let dragging = false;

  /** Whether the running command should give up: the user has taken over. */
  function aborted(): boolean {
    return interrupted || dragging;
  }

  /** Hand a perch gesture to the placement flow and translate its verdict. */
  async function place(request: PlacementRequest): Promise<AvatarCommandResult> {
    const result = await perch.placeOn(request, { shouldAbort: aborted });
    if (aborted()) return fail("interrupted");
    return result.ok ? { ok: true } : fail(result.reason);
  }

  /** Start the fall from where she is now; the answer does not wait for it, as a drag miss does not await its drop. */
  function dropFromHere(): void {
    void deps
      .onRelocated()
      .catch((err) => log.warn("relocate_fall_failed", { error: String(err) }));
  }

  async function moveTo(spot: AvatarSpot, monitor?: number): Promise<AvatarCommandResult> {
    const monitors = await listMonitors();
    if (monitors.length === 0) return fail("unsupported");
    const win = getWindow();
    const [frame, footprint] = await Promise.all([win.frame(), deps.footprint()]);
    let index: number;
    if (monitor === undefined) {
      index = monitorIndexOf(monitors, frame, footprint, deps.floorTolerancePx()) ?? 0;
    } else {
      if (monitor < 0 || monitor >= monitors.length) return fail("not_found");
      index = monitor;
    }
    if (aborted()) return fail("interrupted");
    // A perch pins the character to a window edge — leave it before relocating.
    perch.release();
    const origin = spotOrigin(monitors, monitors[index], frame, spot, footprint);
    await win.moveTo(Math.round(origin.x), Math.round(origin.y));
    if (aborted()) return fail("interrupted");
    noteAvatarMoved();
    dropFromHere();
    return { ok: true };
  }

  async function runCommand(command: AvatarCommand): Promise<AvatarCommandResult> {
    // A cancelled climb or stroll can still be unparking its travel; wait for that before
    // any command places or reads the window, both wrong mid-travel.
    await deps.noteAgentMove();
    switch (command.action) {
      case "sit_on_window":
        return place({ kind: "sit", app: command.app });
      case "peek":
        return place({ kind: "peek", side: command.side });
      case "move_to":
        return moveTo(command.spot, command.monitor);
      case "stand":
        perch.release();
        // The agent-move cancel may have stopped a climb or a fall mid-air.
        dropFromHere();
        return { ok: true };
    }
  }

  async function runParsed(command: AvatarCommand): Promise<AvatarCommandResult> {
    // The user is holding the avatar — the agent does not get to move it out from
    // under them, so refuse rather than queue.
    if (dragging) return fail("interrupted");
    if (moving) return fail("busy");
    moving = true;
    interrupted = false;
    try {
      const result = await runCommand(command);
      // The agent-move cancel may have stopped a climb or a fall mid-air.
      if (!result.ok && !aborted()) dropFromHere();
      return result;
    } catch (err) {
      log.warn("command_failed", { action: command.action, error: String(err) });
      if (!aborted()) dropFromHere();
      return fail("unsupported");
    } finally {
      moving = false;
    }
  }

  async function handleCommand(params: unknown): Promise<AvatarCommandResult> {
    const parsed = parseCommand(params);
    if (parsed === null || "error" in parsed) return fail("unsupported");
    return runParsed(parsed);
  }

  async function command(params: unknown): Promise<AvatarCommandResult | AvatarCommandParse> {
    const parsed = parseCommand(params);
    if (parsed === null) return fail("unsupported");
    return "error" in parsed ? parsed : runParsed(parsed);
  }

  async function readPosition(): Promise<AvatarPosition | null> {
    try {
      const [frame, footprint] = await Promise.all([getWindow().frame(), deps.footprint()]);
      const monitors = await listMonitors().catch((): ScreenMonitor[] => []);
      return {
        x: frame.x,
        y: frame.y,
        monitor: monitorIndexOf(monitors, frame, footprint, deps.floorTolerancePx()),
      };
    } catch (err) {
      log.debug("position_unavailable", { degrade: true, error: String(err) });
      return null;
    }
  }

  async function readState(): Promise<AvatarState> {
    return {
      position: await readPosition(),
      posture: getPosture(),
      vrm: getVrm(),
      moving,
    };
  }

  async function readPerchTargets(): Promise<AvatarPerchTargets> {
    try {
      return await perch.perchTargets();
    } catch (err) {
      log.debug("perch_targets_unavailable", { degrade: true, error: String(err) });
      return { windows: [], edges: ["left", "right"] };
    }
  }

  async function handle(req: AvatarRpcRequest): Promise<unknown> {
    switch (req.method) {
      case "state":
        return readState();
      case "perch_targets":
        return readPerchTargets();
      case "command":
        return handleCommand(req.params);
      default:
        log.warn("unknown_method", { method: req.method });
        return fail("unsupported");
    }
  }

  return {
    start() {
      if (unsubscribe) return;
      unsubscribe = deps.subscribe((req) => {
        // Another subscriber on the channel answers the methods this executor does not own.
        if (!OWNED_METHODS.has(req.method)) return;
        void handle(req)
          .then((result) => deps.respond(req.id, result))
          .catch((err) => {
            log.warn("request_failed", { method: req.method, error: String(err) });
            deps.respond(req.id, fail("unsupported"));
          });
      });
    },
    stop() {
      unsubscribe?.();
      unsubscribe = undefined;
    },
    noteUserDrag() {
      dragging = true;
      if (moving) interrupted = true;
    },
    noteUserDragEnd() {
      dragging = false;
    },
    isBusy: () => dragging || moving,
    command,
    state: () => readState(),
    perchTargets: () => readPerchTargets(),
  };
}
