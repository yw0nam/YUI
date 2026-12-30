/** Public types of the renderer: its options, the per-frame tick context, and the Renderer surface. */
import type { VRM } from "@pixiv/three-vrm";
import type { AttentionKnobs, FramingConfig, GazeKnobs } from "../config/validators/avatar/types";
import type {
  ControlEnvelope,
  EmotionId,
  EmotionRegistry,
  MotionKind,
  MotionRegistry,
  ReactionMarkId,
} from "../contract";
import type { ArmchairEvent, ArmchairPresentation } from "./armchair/presentation";
import type { OrbitAngles } from "./camera/camera-fit";
import type { RenderEmotionSignal } from "./expression/emotion-resolver";
import type { FaceLease } from "./expression/face-leases";
import type { AttentionPhase } from "./expression/gaze/attention";
import type { ScreenAnchor } from "./geometry/probe/project-anchor";
import type { HeldPillEvent, HeldPillPresentation } from "./held-pill/presentation";
import type { BoneOffsets } from "./motion/bone-offsets/bone-offsets";
import type { RenderMotionSignal } from "./motion/playback/motion-controller";
import type { MotionChangeEvent, MotionClaim } from "./motion/playback/motion-playback";
import type { PeekTarget } from "./pin-controller";
import type {
  Hand,
  ToolKind,
  ToolPanelOutcome,
  ToolPanelsPresentation,
} from "./tool-panels/presentation";

export { NOTEPAD_CLIP_IDS } from "./held-notepad/presentation";
export { HELD_PILL_CLIP_IDS } from "./held-pill/presentation";
export type { FaceLease, HeldPillEvent, HeldPillPresentation, MotionChangeEvent, MotionClaim };

export interface RendererOptions {
  /** Canvas element to mount the VRM render. */
  mount: HTMLElement;
  /**
   * motion registry (configs/motions.json). When injected, playMotion operates.
   * If absent, playMotion warns then no-ops. Can be injected later via setMotionRegistry.
   */
  motionRegistry?: MotionRegistry;
  /**
   * emotion registry (configs/emotion_registry.json). When injected, a face resolves through
   * its candidates and variants; if absent, showFace warns then no-ops. Can be injected later
   * via setEmotionRegistry.
   */
  emotionRegistry?: EmotionRegistry;
  /** Fit-to-bounds framing; live path is setFraming. Absent until the config arrives. */
  framing?: FramingConfig;
  /** Cursor-gaze tracking thresholds; live path is setGaze. Absent until the config arrives. */
  gaze?: GazeKnobs;
  /** Alpha (0, 1] a rendered pixel must reach to count as the character; live path is setHitTestThreshold. */
  hitTestThreshold?: number;
}

/** Context passed every rAF frame, **before the mixer step and vrm.update(dt)**. */
export interface TickContext {
  /** Currently loaded VRM (hook is invoked only when vrm exists). */
  readonly vrm: VRM;
  /** Time elapsed since the previous frame (seconds). */
  readonly dt: number;
  /** Total elapsed time since the first frame (seconds). */
  readonly elapsed: number;
}

/** Frame hook before the mixer. Expression changes and anything the mixer must see go here; a bone rotation on top of the motion goes through `onBoneOffsets`. */
export type TickFn = (ctx: TickContext) => void;

/** Frame hook that adds bone rotations on top of what the motion wrote through `add`. */
export type BoneOffsetFn = (ctx: TickContext, add: BoneOffsets["add"]) => void;

/** loadVRM result — model name read from VRMC_vrm/VRM0 meta (null if absent), and the portrait when asked. */
export interface VrmLoadResult {
  metaName: string | null;
  /** A PNG data URL of her head drawn from this model; absent when not asked for, null when it failed. */
  portrait?: string | null;
}

export interface Renderer {
  /** Load or hotswap VRM. If an existing model exists, prepare new model, dispose old, then replace. Returns the meta name and, when asked, her portrait. */
  loadVRM(url: string, opts?: { portrait?: boolean }): Promise<VrmLoadResult>;
  /**
   * Register frame hook. Called **before the mixer step and vrm.update(dt)**;
   * fires only when currentVrm exists. The mixer overwrites a bone rotation written here;
   * use `onBoneOffsets` for one. Returns unregister function.
   */
  onTick(fn: TickFn): () => void;
  /**
   * Register a listener called inside the gaze step, after the tick hooks of that frame,
   * when the shaped gaze target jumps by at least shiftDeg. Returns unregister function.
   */
  onGazeShift(fn: () => void): () => void;
  /** Register a listener called once for each listening nod signal. Returns unregister function. */
  onAttentionNod(fn: () => void): () => void;
  /** Adds rotations on top of what the motion wrote each frame, after the mixer and before cursor gaze. */
  onBoneOffsets(fn: BoneOffsetFn): () => void;
  /**
   * Apply render directive per render contract and return the lease of the face it showed
   * (null when the envelope carries no emotion), motion → playMotion (null returns to idle,
   * absent leaves the current motion). Pure routing is handled by ./apply-directive routeDirective.
   */
  applyDirective(env: ControlEnvelope): FaceLease | null;
  /**
   * Show a face on top of her face stack and return the lease that gives it back.
   * Operates only when registry is injected and VRM is loaded; the newest face shows.
   */
  showFace(emotion: RenderEmotionSignal): FaceLease;
  /** Show a face only while no other face but one beneath is held; null when one is. */
  showFaceIfResting(emotion: RenderEmotionSignal): FaceLease | null;
  /**
   * Show a face beneath every held face: at once when none is held, else when they are
   * given back. Any other face shown meanwhile covers it.
   */
  showFaceBeneath(emotion: RenderEmotionSignal): FaceLease;
  /**
   * The expression her face rests on while no face is held: the Mood's emotion at its resting
   * weight, or null for neutral. Shown at once when no face is held.
   */
  setRestingEmotion(rest: { id: EmotionId; weight: number } | null): void;
  /** How long a lease's releaseAfterHold waits before giving its face back. */
  setFaceHoldMs(ms: number): void;
  /**
   * Inject (or replace) emotion registry. When injected, recomputes hasExpression predicate
   * relative to current VRM and (re)generates EmotionResolver.
   */
  setEmotionRegistry(registry: EmotionRegistry): void;
  /** Whether the loaded body (or, before one loads, the registry) can show this emotion id. */
  canResolveEmotion(id: string): boolean;
  /**
   * Set lipsync mouth-open target (amplitude-only). Value is clamped to [0,1] and
   * smoothly (lerp) applied each frame via `aa` preset. Does not touch blink/lookAt/emotion keys.
   */
  setMouthOpen(value: number): void;
  /** Stop lipsync — ease mouth to 0 (closed). */
  stopMouth(): void;
  /** Feed Tier 1's ambient blink pulse (0..1) to face-blink, which writes the lids each frame. */
  setAmbientBlink(weight: number): void;
  /** Lookup motion registry and play VRMA. Registry must be injected to operate. Returns the claim of the clip it started, or null when none started. */
  playMotion(motion: RenderMotionSignal | null): MotionClaim | null;
  /** Ends a kept oneshot's keep; a return to baseline asked while it was kept (a null `playMotion`) plays now. */
  releaseKeptMotion(): void;
  /** Ends a state motion: back to baseline where it plays, else no longer the return target of a clip covering it. */
  endStateMotion(id: string): void;
  /** Subscribes to motion start and end events; returns an unsubscribe function. */
  onMotionChange(listener: (event: MotionChangeEvent) => void): () => void;
  /** Currently committed motion (variant-resolved) — null before any playback. */
  getCurrentMotion(): {
    id: string;
    vrma_path: string;
    kind: MotionKind;
    transient: boolean;
  } | null;
  /**
   * Inject (or replace) motion registry. When injected, (re)generates MotionController; if
   * VRM is already loaded, plays the idle baseline.
   */
  setMotionRegistry(registry: MotionRegistry): void;
  /**
   * Restrict the ambient idle pool to these variant paths (the user's selection on the Motion and desktop page).
   * Applies to the next rotation — a variant already playing finishes its cycle first.
   */
  setIdleVariants(paths: readonly string[]): void;
  /** Replace the fit-to-bounds framing; refits at once when a VRM is loaded. */
  setFraming(framing: FramingConfig): void;
  /**
   * Draw the framing of a `width` × `height` window — her window's size in the travel —
   * at canvas offset `(x, y)`; null draws it to fill the whole canvas. A travel parks the
   * OS window over its whole path and uses this to keep the character's on-screen size
   * and every camera-projected consumer (feet anchor, width, hit test) that of her window
   * while she moves inside the parked canvas.
   */
  setViewWindow(view: { x: number; y: number; width: number; height: number } | null): void;
  /**
   * Set this view window — and stage framing when given — for the window resize
   * `resizeWindow` makes, applying them and drawing her with the new canvas size in
   * one step; a newer call supersedes this one's framing.
   */
  resizeWith(
    framing: {
      viewWindow: { x: number; y: number; width: number; height: number } | null;
      stageFraming?: number;
    },
    resizeWindow: () => Promise<void>,
  ): Promise<void>;
  /** Cuts everything below this world y out of the render; null (or a non-finite value) clears the cut. */
  setFloorClipY(y: number | null): void;
  /**
   * While enabled during `entrance_peek`, arm the bottom-edge IK that pins her hands to the
   * canvas bottom edge; it steps out on its own for "shh" and for a drop. Disabling releases it.
   */
  setBottomEdgeGrip(enabled: boolean): void;
  /**
   * Set mouse-wheel zoom multiplier. Factor multiplied by fit distance (>1 ⇒ closer ⇒ larger).
   * Non-finite or identical values are no-ops. Clamping and persistence are caller's responsibility (src/io + main.ts).
   */
  setZoom(z: number): void;
  /**
   * Set orbit viewpoint (radians). azimuth is free (immediately applied); polar eases and narrows to [60°,120°]
   * while perched, then returns to saved free angle on perch release.
   * Clamping (free [2°,178°]) and persistence are caller's responsibility (src/io + main.ts).
   */
  setOrbit(angles: OrbitAngles): void;
  /**
   * Her feet in the pet window's client CSS px (box centre x/z, lowest corner y). null if VRM not loaded.
   * Changes whenever camera is refit via resize/zoom — used to pin UI input to feet.
   */
  getCharacterAnchor(): ScreenAnchor | null;
  /** In a `width` × `height` window at stage framing `k`: her feet's share of its height, and how much larger than now she is drawn; null with no VRM. */
  getFrameFit(
    width: number,
    height: number,
    k: number,
  ): { feetShare: number; scale: number } | null;
  /**
   * In a `width` × `height` window at stage framing `k`: how far down the canvas the floor
   * plane's centre line sits at world height `worldY`, as a share of its height; null with no
   * VRM or camera. The torso seam probe: `getFrameFit` projects the box corner nearest the
   * camera, this the mid-plane the entrance cuts its seam along.
   */
  getFloorSeamShare(width: number, height: number, k: number, worldY: number): number | null;
  /** Eases her framing from her own (0) to the stage's (1: her height alone, head-on, no zoom); non-finite ignored, others clamped. */
  setStageFraming(k: number): void;
  /**
   * How wide she stands in the pet window's client CSS px, across the body box (rest
   * pose, carried by the peek's x and z) at the feet. null if the VRM is not loaded — a
   * jump sizes the gap it will clear by it.
   */
  getCharacterWidthPx(): number | null;
  /**
   * Per-pixel alpha hit test: true when the rendered character pixel under the point
   * (x, y) in the pet window's client CSS px — e.g. MouseEvent.clientX/clientY — is
   * opaque (alpha ≥ threshold) — the true silhouette, including hair/transparent-
   * texture edges. Converted internally to stage-local via the renderer's own
   * cached mount rect. Samples a CPU-side low-res alpha grab refreshed inside the
   * render loop (with a 3×3 dilation so thin features stay hittable). False when
   * no VRM/grab is available yet. No GL readback happens here — the readback is
   * in the rAF loop.
   */
  hitTest(x: number, y: number): boolean;
  /**
   * Her live silhouette's box in the pet window's client CSS px — hitTest's space — from the
   * same low-res alpha grab: the outer edges of every opaque cell. null until a grab and a
   * threshold exist.
   */
  getSilhouetteBounds(): { left: number; right: number; top: number; bottom: number } | null;
  /**
   * Set the alpha threshold (0..1) the per-pixel hit test compares against.
   * Sourced from configs/avatar.json `hit_test.alpha_threshold` via main.ts.
   * Non-finite or out-of-(0,1] values are ignored.
   */
  setHitTestThreshold(threshold: number): void;
  /**
   * Live one-shot probe used at drop time to decide if the character is over a
   * window. Projects the live hips bone (+SEAT_DROP) to the pet window's client CSS
   * px (`seatPx`) and measures the current on-screen pixel height (`charHpx`). null
   * when no VRM is loaded or bones/projection are unavailable.
   */
  getPerchProbe(): { seatPx: { x: number; y: number }; charHpx: number } | null;
  /** The landing bounce about `origin` (the pet window's client CSS px), else about the live seat, skipped without one; the caller skips it under reduced motion. */
  land(origin?: { x: number; y: number }): Promise<void>;
  /** Fades the canvas out; it stays invisible until the next `land` or `appear`. */
  vanish(): Promise<void>;
  /** Fades the canvas in, with no bounce. */
  appear(): Promise<void>;
  /**
   * Live hand positions in the pet window's client CSS px, projected the same way the
   * feet and seat anchors are. null with no VRM or no hand bones. Diagnostic: it is how a mover
   * measures where the hands actually land against the thing they reach for.
   */
  getHandAnchors(): { left: { x: number; y: number }; right: { x: number; y: number } } | null;
  /** Live head/chest/hips projections in the pet window's client CSS px plus the character's current screen height. */
  getTapPoints(): {
    head: { x: number; y: number } | null;
    chest: { x: number; y: number } | null;
    hips: { x: number; y: number } | null;
    charHpx: number;
  } | null;
  /**
   * Enter/exit perch-align mode. While a target is set, the seat (live hips
   * +SEAT_DROP) is pinned every frame to `edgeLocalYpx` (the target window's top
   * edge in pet-window-local px) via a dedicated additive vertical offset. null
   * clears the offset — idle/cycle rendering is unaffected when unset.
   * The `window_sit` motion itself is driven separately via the normal directive path.
   */
  setPerchTarget(target: { edgeLocalYpx: number } | null): void;
  /** Current perch active state — used by occlusion poll to detect perch end. */
  isPerched(): boolean;
  /** Whether a seat or a window sit holds her: the armchair or a perched sit. */
  isSeated(): boolean;
  /** Sets or clears the side-peek pin, easing a clear over `release`; false if a perch refuses. */
  setPeekTarget(target: PeekTarget | null, release?: { easeMs: number }): boolean;
  /** Cuts every pose transition at once — the perch and peek pins, the armchair, the camera and the motion crossfade — and resolves once a frame of the standing pose is drawn, for a pose changed while her canvas is hidden. */
  cutPose(): Promise<void>;
  /**
   * Ease the character's root yaw (radians, 0 = camera-facing) to `rad` over `easeMs`.
   * The ambient stroll turns the body toward its travel direction through this.
   */
  setBodyYaw(rad: number, easeMs: number): void;
  /**
   * Screen pixels spanning one world metre at the current framing, measured at the
   * feet. null when no VRM is loaded — the stroll derives its ground speed from this
   * so the feet never slide at any window size or zoom.
   */
  getPxPerMetre(): number | null;
  /**
   * Cycle length (s) of a registered motion's loaded clip, null until it is cached.
   * A looping clip repeats on its own duration, which is what a ground speed must divide by.
   */
  getMotionDuration(id: string): number | null;
  /**
   * Vertical travel (signed metres) the loader levelled out of a `root_lock_y` clip —
   * what a mover has to supply by moving the window. null until the clip is cached,
   * 0 for a clip that keeps its own travel.
   */
  getMotionTravelY(id: string): number | null;
  /**
   * The same travel at one point in the clip, interpolated between its keyframes —
   * the curve the clip actually rises on, so a mover can follow it instead of a straight
   * line. Signed metres from the clip's first key. null until the clip is cached.
   */
  getMotionTravelAt(id: string, timeS: number): number | null;
  /**
   * Clip-local playhead (s) of the committed motion. null when nothing is playing. Pairs
   * with getMotionTravelAt only for a variant-free id: a pool plays a variant, not its
   * representative clip.
   */
  getCurrentMotionTime(): number | null;
  /**
   * Load a registered motion's clip into the cache without playing it, so its duration
   * and travel can be read before the motion starts. Resolves once loaded or given up on.
   */
  preloadMotion(id: string): Promise<void>;
  /**
   * Enable/disable the idle 30fps cap at runtime. Enabled (default) caps ambient-only
   * frames to IDLE_FPS; disabled renders idle frames at full refresh. Pause-on-hidden
   * is always on and unaffected by this toggle.
   */
  setIdleThrottleEnabled(enabled: boolean): void;
  /** Stops stepping and drawing at once, whatever the document's visibility. */
  suspend(): void;
  /** Restarts the frame loop, or waits for the document to be visible when it is hidden. */
  resume(): void;
  /** Replace the cursor-gaze tracking thresholds; applies from the next frame. */
  setGaze(gaze: GazeKnobs): void;
  /**
   * Turn her eyes, head and neck this far from the front (yaw positive to screen right, pitch
   * positive up), whether or not she follows the cursor; null eases them back. A tool panel and a
   * conversation phase keep her gaze.
   */
  setGazeAversion(turn: { yawDeg: number; pitchDeg: number } | null): void;
  /** Hold or release a conversation phase; the gaze arbitrator resolves their priority. */
  setAttentionPhase(phase: AttentionPhase, held: boolean): void;
  /** Replace the conversation attention tunables; applies from the next frame. */
  setAttention(knobs: AttentionKnobs): void;
  /** Stops attention aversions, the head roll and nods while the OS asks for reduced motion. */
  setReducedMotion(reduced: boolean): void;
  /** True while a conversation phase is effective, or its speaking linger is still running. */
  isAttentionActive(): boolean;
  /**
   * Enable/disable cursor-gaze head+eye tracking at runtime. Disabled ⇒ the damped
   * gaze eases back to neutral (no snap) and the motion/eyes are left untouched once settled.
   */
  setGazeEnabled(enabled: boolean): void;
  /**
   * Enable/disable the ambient eye saccades at runtime. Disabled ⇒ the eye offset eases
   * back to the gaze value.
   */
  setGazeSaccades(enabled: boolean): void;
  /**
   * Latest OS-cursor position in the pet window's client CSS px — e.g. MouseEvent.
   * clientX/clientY; null = unavailable. Converted internally to stage-local
   * before forwarding to cursor-gaze.
   */
  setGazeCursor(pos: { x: number; y: number } | null): void;
  /** Shows these tool panels, or none. Safe to call at any time, with any presentation. */
  setToolPanels(presentation: ToolPanelsPresentation | null): void;
  /** Flashes the done or failed mark on this kind's panel. Safe to call at any time. */
  markToolPanelOutcome(kind: ToolKind, outcome: ToolPanelOutcome): void;
  /** Shows a speech or touch Reaction mark beside her head or cheek, replacing any active mark. */
  showReactionMark(mark: ReactionMarkId): void;
  /** Turns all Reaction marks on or off (including Puzzled question and bulb). */
  setReactionMarksEnabled(enabled: boolean): void;
  /** Sets the preferred hand side for speech and touch Reaction marks. */
  setReactionMarksHand(hand: Hand): void;
  /** Starts or updates the held Quit pill performance, or clears it; returns false until both HELD_PILL_CLIP_IDS are preloaded via preloadMotion or when it cannot start. */
  setHeldPill(presentation: HeldPillPresentation | null): boolean;
  /** Subscribes to the held pill's contact, at_chest, release, done and dropped beats; returns an unsubscribe function. */
  onHeldPill(listener: (event: HeldPillEvent) => void): () => void;
  /** Seats her in the armchair at the rest asked for, or (null) stands her up out of it. */
  setArmchair(presentation: ArmchairPresentation | null): void;
  /** Takes her out of the armchair at once: no stand-up, and no later clip returns to it. */
  cutArmchair(): void;
  /** Subscribes to her sitting in the armchair, leaving it, and its failing to load; returns an unsubscribe function. */
  onArmchair(listener: (event: ArmchairEvent) => void): () => void;
  /** Shows or hides the Mouth tape on her mouth; no-op while the loaded VRM gave no mouth. */
  setMouthTape(on: boolean): void;
  /** Whether the Mouth tape is on her mouth: asked for, and the loaded VRM gave a mouth. */
  isMouthTaped(): boolean;
  /** Shows or hides the held Notepad she holds in both hands. */
  setNotepad(on: boolean): void;
  /** Whether the held Notepad is visible on screen. */
  isNotepadHeld(): boolean;
  /** Stop rAF loop + release GPU resources. */
  dispose(): void;
}
