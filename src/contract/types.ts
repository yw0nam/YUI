/**
 * YUI ↔ backend contract — TypeScript types. These types are the wire schema source of truth.
 *
 * Transmission protocol summary:
 *  - Control signals (emotion_id/motion_id/voice) arrive as arguments to the server-side
 *    `generate_express` tool-call (flat arguments).
 *  - Speech text is not a tool-call but a separate assistant text stream (response.output_text.delta).
 *  - Both generate_express and emotion are optional — turns without them remain idle and retain the prior expression.
 */

// concept-owner: websocket-api

import type { AttachedFile } from "./local-access";

// ─────────────────────────────────────────────────────────────────────────────
// Emotion Vocabulary
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Emotion enum that the backend can send each turn.
 * The standard 6 emotions match the VRM 1.0 preset as-is; the 4 extended emotions map via fallback chain.
 */
export type EmotionId =
  | "neutral"
  | "happy"
  | "angry"
  | "sad"
  | "relaxed"
  | "surprised"
  | "thinking"
  | "curious"
  | "sleepy"
  | "embarrassed";

/** How strongly an Express cue's emotion shows; a cue with no strength shows it in full. */
export const EXPRESS_STRENGTHS = ["low", "medium", "high"] as const;
export type ExpressStrength = (typeof EXPRESS_STRENGTHS)[number];
export const isExpressStrength = (v: unknown): v is ExpressStrength =>
  typeof v === "string" && (EXPRESS_STRENGTHS as readonly string[]).includes(v);
/** Face intensity per strength. */
export const EXPRESS_STRENGTH_INTENSITY: Record<ExpressStrength, number> = {
  low: 0.45,
  medium: 0.75,
  high: 1,
};

/** Normalized form of `ExpressArgs.emotion_id` and its `strength`. */
export interface EmotionSignal {
  id: EmotionId;
  strength?: ExpressStrength;
}

/** How a face leaves the eyes to ambient blink. */
export const BLINK_MODES = ["allow", "floor", "suppress"] as const;
export type BlinkMode = (typeof BLINK_MODES)[number];

/** VRM preset expressions the face-blink owner writes. */
export const LID_EXPRESSION_KEYS = ["blink", "blinkLeft", "blinkRight"] as const;
export type LidExpressionKey = (typeof LID_EXPRESSION_KEYS)[number];
export const isLidExpressionKey = (key: string): key is LidExpressionKey =>
  (LID_EXPRESSION_KEYS as readonly string[]).includes(key);

/** One face a candidate shows: VRM expression keys and their weights. */
export interface EmotionCandidate {
  /** Literal VRM expression keys shown together; every key must exist on the loaded model. */
  keys: Record<string, number>;
  /** Ambient blink handling; omitted means the validator infers it from the lid weights. */
  blink?: BlinkMode;
}

/**
 * A single entry from configs/emotion_registry.json.
 * Candidates are the fallback chain; variants are alternative faces for the same emotion.
 */
export interface EmotionRegistryEntry {
  /** Face candidates in fallback order; the first whose keys all exist on the model is the base. */
  candidates: EmotionCandidate[];
  /** Alternative faces, each usable when all its keys exist on the model. */
  variants?: EmotionCandidate[];
}

export type EmotionRegistry = Partial<Record<EmotionId, EmotionRegistryEntry>>;

// ─────────────────────────────────────────────────────────────────────────────
// Motion Registry
// ─────────────────────────────────────────────────────────────────────────────

export type MotionKind = "ambient" | "reactive" | "state" | "oneshot";
export type InterruptPolicy = "replace" | "ignore";

/** Normalized form of `ExpressArgs.motion_id` — the registry key is all the wire carries. */
export interface MotionSignal {
  /** registry key. */
  id: string;
}

/**
 * A single entry from configs/motions.json. The registry is the source of truth for priority/interrupt —
 * the backend only needs to know the ID string.
 */
export interface MotionRegistryEntry {
  /** VRMA file path (Vite public → "/motions/<id>.vrma"). When variants are used, this is the default/representative path (=variants[0]). */
  vrma_path: string;
  /** Authored clip a clip override falls back to when its override fails to load; renderer-only, never read from configs. */
  default_vrma_path?: string;
  /** Pool of 2+ VRMAs. If present, the client selects one per entry for playback (variant_policy); otherwise uses vrma_path alone. */
  variants?: string[];
  /** Idle only: the pool at a non-neutral closeness, replacing `variants`; each includes `vrma_path`. */
  closeness_variants?: { closer?: string[]; distant?: string[] };
  /** Id of a registered motion played once when this clip fails to load, before the baseline. */
  fallback?: string;
  /** Selection policy when variants exist. Default "random". */
  variant_policy?: "random" | "sequential";
  /** Milliseconds to hold the final (settling) frame before swapping to the next variant in a cycle motion. If absent/0, swap immediately. Requires variants>1 + loop. */
  cycle_dwell_ms?: number;
  /** Entry-level default crossfade in milliseconds — used when signal omits fade_ms. Falls back to 200 if absent. */
  fade_ms?: number;
  /** If true, single-variant loop motions self-crossfade loop seams instead of using hard LoopRepeat. */
  crossfade_loop?: boolean;
  /** ping-pong (forward↔reverse) loop. requires loop=true. mutually exclusive with crossfade_loop. */
  pingpong?: boolean;
  /** [min,max] ping-pong round trips before a multi-variant motion swaps variant. default [1,1]. ignored for single-variant (continuous). */
  loop_cycles?: [number, number];
  /** If false, excluded from agent vocabulary — local render only. Default true. */
  broker_publish?: boolean;
  /**
   * Level the clip's hips-Y track onto the body's rest height, keeping the curve that
   * came out. For a clip whose rise or fall IS the movement (the climbs): the mover
   * replays that curve by moving the window, so anything left in the track plays twice.
   */
  root_lock_y?: boolean;
  /** Keeps the clip's horizontal hips translation instead of mean-centring it — for a clip whose frame is shared with a prop. */
  root_keep_xz?: boolean;
  /** Keep the lowest sole on the floor while this motion plays (see docs/guide/motions.md § Grounding). */
  grounded?: boolean;
  kind: MotionKind;
  loop: boolean;
  /** 0~100, higher is higher priority. */
  priority: number;
  interrupt_policy: InterruptPolicy;
}

export type MotionRegistry = Record<string, MotionRegistryEntry>;

// ─────────────────────────────────────────────────────────────────────────────
// Voice Schema
// ─────────────────────────────────────────────────────────────────────────────

/** One property of a voice schema: a bounded string, or an array of one enum's values. */
export type VoiceSchemaProperty =
  | { type: "string"; description: string; maxLength?: number; enum?: string[] }
  | {
      type: "array";
      description: string;
      items: { type: "string"; enum: string[] };
      maxItems?: number;
    };

/** The closed JSON Schema subset in which a TTS provider declares its voice direction. */
export interface VoiceSchema {
  type: "object";
  properties: Record<string, VoiceSchemaProperty>;
  required: string[];
  additionalProperties: false;
}

// ─────────────────────────────────────────────────────────────────────────────
// Control Signal Envelope
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Arguments of the `generate_express` tool-call = transport payload.
 * FLAT string arguments — these are the only control fields that actually traverse the wire. All are optional;
 * turns without generate_express are empty.
 * Silence is represented by speech_text being an empty string.
 */
export interface ExpressArgs {
  /** Emotion enum id. If absent, retain prior expression. Client normalizes to EmotionSignal{id, strength}. */
  emotion_id?: string;
  /** Strength of emotion_id; ignored without one. */
  strength?: ExpressStrength;
  /** Motion registry key. If absent, client derives from emotion. Normalized to MotionSignal{id}. */
  motion_id?: string;
  /** Voice direction in the active provider's schema — sent beside the audio request, never spoken. */
  voice?: Record<string, unknown>;
  /** The voice schema id the backend validated this voice against. */
  voice_spec_id?: string;
}

/** Token usage from the backend's last stream chunk — input for tracking current session token consumption. */
export interface Usage {
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
}

/** The chat protocols YUI speaks, in the connection page's option order. */
export const CHAT_APIS = ["chat_completions", "websocket"] as const;

/** One chat protocol. */
export type ChatApi = (typeof CHAT_APIS)[number];

export const isChatApi = (v: unknown): v is ChatApi =>
  typeof v === "string" && (CHAT_APIS as readonly string[]).includes(v);

export const isWebSocketApi = (api: ChatApi | undefined): boolean => api === "websocket";

/** The kinds of tool panel a call raises, in the order the client knows them. */
export const TOOL_KINDS = ["web", "terminal", "files"] as const;

/** What a tool panel stands for. */
export type ToolKind = (typeof TOOL_KINDS)[number];

/** The tool panel a call raises: a kind, or "none" for her own acts. */
export type ToolPanel = ToolKind | "none";

/** Derived from client observation of function_call items from the backend's native tools (not express). */
export interface ToolStatus {
  state: "idle" | "running" | "done" | "failed" | "error";
  /** function_call name. */
  tool_id?: string;
  /** The call this state belongs to, when the source names one. */
  call_id?: string;
  /** The tool panel of a client-run tool: its kind, or "none" for her own acts. */
  panel?: ToolPanel;
}

/** Canonical Reaction mark ids (manpu-derived symbols shown beside her head or cheek). */
export const REACTION_MARK_IDS = [
  "anger",
  "sweat",
  "zzz",
  "note",
  "heart",
  "exclamation",
  "question",
  "ellipsis",
  "bulb",
  "blush",
] as const;
export type ReactionMarkId = (typeof REACTION_MARK_IDS)[number];

/**
 * Client-internal normalized form. Combines express arguments + text stream + native
 * function_call observation into render directive input. Not a wire schema but a form reconstructed by the client.
 */
export interface ControlEnvelope {
  // --- generate_express tool-call arguments (only when present) ---
  // Silence is represented by speech_text being an empty string.
  emotion?: EmotionSignal | null;
  motion?: MotionSignal | null;
  /** generate_express.voice — provider-shaped voice direction. Backend-caller routes via onCue; tts-pipeline sends it beside the sentence, not in it. */
  voice?: Record<string, unknown> | null;

  // --- Client-only render input (not carried on generate_express) ---
  mark?: ReactionMarkId;

  // --- Assembled from text stream (not a tool field) ---
  /** Accumulated response.output_text.delta. Empty string if no utterance. */
  speech_text: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Input Context Schema (client → backend)
// ─────────────────────────────────────────────────────────────────────────────

/** Capture source. User selects a monitor or the currently focused window. */
export type ScreenSource =
  | { kind: "monitor"; index: number; label?: string }
  | { kind: "front_window" };

/** Why a capture produced no image. */
export type CaptureFailureReason =
  | "screen_recording_denied"
  | "app_excluded"
  | "no_user_window"
  | "window_hung"
  | "window_minimized"
  | "window_cloaked"
  | "window_access_denied"
  | "capture_policy_unavailable"
  | "unsupported_platform"
  | "window_capture_failed"
  | "screen_capture_failed";

/** Why a turn's image was not sent to the backend. */
export type TurnImageDropReason = "image_too_large" | "image_transport_unsupported";

/** Why no screenshot image is attached to the system context. */
export type ScreenshotNotAttachedReason = CaptureFailureReason | TurnImageDropReason;

export interface Posture {
  state: "standing" | "sitting" | "peeking" | "dragging" | "walking" | "climbing" | "falling";
  /** What she sits on when it is no window. */
  seat?: "armchair";
  perched_on?: {
    /** Stable app-owner name. */
    app?: string;
    window_title?: string;
    /** The edge she rests on: the top of a window she sits on, or the left or right side she peeks from. */
    edge?: "top" | "left" | "right";
  };
}

/** Current posture plus when it last changed. Always present; `standing` is the free state. */
export interface BodyState {
  posture: Posture;
  /** Epoch ms (wall clock) of the posture change — survives the window being hidden. */
  since: number;
}

/** Whether the pose holds: a cue's emotion plays and its motion is dropped. */
export function poseHolds(posture: Pick<Posture, "state">): boolean {
  return posture.state === "sitting" || posture.state === "peeking";
}

/** Pet window origin in screen points, plus the monitor holding it. */
export interface AvatarPosition {
  x: number;
  y: number;
  monitor: number | null;
}

/** Where the body is: on the desktop, or on the Settings stage during a visit. */
export type Place = "desktop" | "settings_stage";
/** What she holds, if anything: the Quit pill during a Quit take, or a notepad on screen while a reply she began with her mouth taped is on her bubble, her mouth is still taped, and no other motion has taken her body. */
export type Holding = "quit_pill" | "notepad" | null;
/** What is on her mouth, if anything: the Mouth tape while her voice cannot speak. */
export type Mouth = "taped" | null;
/** What keeps her away, if anything: manual Step aside, a presentation hold, or the OS screen lock. */
export type AwayKind = "stepped_aside" | "presenting" | "screen_locked" | null;

/** Whether her voice can speak, and whether the reply bubble shows. */
export interface OutputState {
  voice: "on" | "off" | "unreachable";
  bubble: "always" | "voice_only";
}

/** Her last doze in the armchair, in whole minutes. */
export interface DozeFact {
  for_min: number;
  /** Null while she dozes. */
  woke_min_ago: number | null;
}

/** How she moved the window aside. */
export type WindowPushAction = "push" | "kick";

/** The last window she moved aside at idle, in whole minutes. */
export interface WindowPushFact {
  /** The YUI window name (Settings, Threads) or the foreign app's name. */
  window: string;
  action: WindowPushAction;
  ago_min: number;
}

/** The body facts every turn and every Pull reads. */
export interface StateBody {
  posture: Posture;
  since: number;
  /** Whole minutes since `since`. */
  for_min: number;
  place: Place;
  holding: Holding;
  mouth: Mouth;
  away: AwayKind;
  /** Absent before her first doze in the armchair and once she leaves it. */
  doze?: DozeFact;
  /** Absent once it is 30 minutes old, and for a kick that gave a turn of its own. */
  window_push?: WindowPushFact;
}

/** The body facts Pull and loopback HTTP add to the core. */
export interface StateBodySnapshot extends StateBody {
  position: AvatarPosition | null;
  moving: boolean;
  vrm_id: string | null;
  vrm_label: string | null;
}

/** One character's Mood in force at the snapshot's time: the decayed intensity, never the stored record's. */
export interface MoodFact {
  emotion_id: "sad" | "happy" | "relaxed" | "sleepy" | "angry" | "embarrassed";
  /** The strength after decay. */
  intensity: "low" | "medium" | "high";
  reason: string;
  updated_at: number;
}

/** One preset in the window registry: its name, whether its window is open, and whether it is this window's preset. */
export interface CharacterEntry {
  name: string;
  open: boolean;
  me: boolean;
}

/** The facts every turn and every Pull reads, from one reader. */
export interface StateCore {
  /** ISO 8601 local wall-clock time with offset. */
  time: string;
  /** IANA time zone name. */
  timezone: string;
  body: StateBody;
  output: OutputState;
  frontmost?: FrontmostState;
  do_not_disturb?: ClientContext["do_not_disturb"];
  mood: MoodFact | null;
  relations: NonNullable<ClientContext["relations"]>;
  together: { first_met_on: string; day: number } | null;
  /** Local ISO time of the last recorded presence, or null before the first. */
  last_together: string | null;
  /** Every preset, open ones in open order then the rest in registry order. */
  characters: CharacterEntry[];
}

/** The Mood facts Pull adds the minutes since the write to. */
export interface StateMoodSnapshot extends MoodFact {
  for_min: number;
}

/** The decision model's state the agent may read; connection details stay out. */
export type DecisionModelState = "connected" | "off" | "refused" | "used_up" | "unreachable";

/** Everything Pull and loopback HTTP read: the core plus the async facts only they need. */
export interface StateSnapshot extends StateCore {
  body: StateBodySnapshot;
  mood: StateMoodSnapshot | null;
  running_since: string;
  permissions: { screen_recording: "granted" | "denied" | "unknown" };
  /** Off while the switch is off, paused or the accepted key is missing; otherwise the recorded health. */
  decision_model: DecisionModelState;
  /** Main's window only, when a Thread waits. */
  threads_waiting?: ClientContext["threads_waiting"];
}

/** The one state reader: core() is synchronous for Push; read() adds the async facts. */
export interface StateReader {
  core(nowMs?: number): StateCore;
  read(): Promise<StateSnapshot>;
}

/** Latest frontmost-window sample. Fields absent when the platform did not resolve them. */
export interface FrontmostState {
  app?: string;
  window_title?: string;
  /** Epoch ms (wall clock) of the last frontmost transition — stable across unchanged polls. */
  since: number;
}

/**
 * Internal shape returned by packageContext. Carries user utterance and screenshot data_url
 * for assembly into the request — NOT serialized to the system message.
 */
export interface InputContext {
  /** Keyboard input or STT result (internal use only; not included in system context). */
  user_text?: string;

  env: {
    /** ISO 8601. */
    timestamp: string;
    /** Example: "Asia/Seoul". Always filled by client. */
    timezone: string;
  };

  screenshot?: {
    /** Explicitly specifies the toggle state itself. */
    enabled: boolean;
    source: ScreenSource;
    /** Captured window owner and title when `source.kind === "front_window"` succeeded. */
    window?: { app: string; title?: string };
    /** Reason no screenshot image is attached. */
    not_attached?: ScreenshotNotAttachedReason;
    /** "data:image/jpeg;base64,..." or "https://...". Internal use only; removed from system context. */
    data_url?: string;
  };

  /** User-attached images (data URLs). Internal use only; not included in system context. */
  user_images?: string[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Flat client_context — the system message object sent to the backend each turn.
// Contains only context (env, screenshot meta, trigger) — NO user utterance text.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * cue forwarded from schedule/proactive firing sources. id is omitted from the wire shape.
 * context is user-authored intent — built-in touch/gesture cues send a label only.
 */
export interface CueMeta {
  label: string;
  context?: string;
}

/** one item in a signals.kind burst. heterogeneous by design — taxonomy owned by the signal producers and the backend, client forwards verbatim. */
export type SignalItem = Record<string, unknown>;

export type SignalEnvelope = {
  source: string;
  event_type: string;
  /** urgent: handle now, skips the proactive pacer; batched: wait for a lull or the bound. */
  delivery: "urgent" | "batched";
  /** A reminder the user asked for: it passes a Focus, a Rest and an off span, whatever its delivery. */
  interruption_level?: "time-sensitive";
  event_id: string;
  occurred_at: number;
  /** producer's one-line origin, at most 120 code points; rendered by the UI, not sent in client_context. */
  label?: string;
};

export type SignalGroup = {
  envelope: SignalEnvelope;
  items: SignalItem[];
  /** Id of the plugin whose MCP server sent the group; absent for HTTP and Thread groups. */
  plugin?: string;
  /**
   * Set when the batch buffer dropped this group's items at its five-group cap: the
   * envelope keeps source and title, and `more` counts overflowed groups left off the list.
   */
  overflow?: { more: number };
};

// ── Asks (docs/reference/websocket-transport.md § Asks) ──

export interface AskChoice {
  id: string;
  label: string;
  tone?: "primary" | "danger";
}

/** Picked choice ids and free text answering one question in an Ask. */
export interface QuestionAnswer {
  choice?: string;
  choices?: string[];
  text?: string;
}

/** One question inside an Ask. */
export interface AskQuestion {
  id: string;
  prompt: string;
  choices: AskChoice[];
  /** Whether several choices may be picked. */
  multiple?: true;
  /** Whether free text is accepted. */
  text: boolean;
  placeholder?: string;
}

export interface Ask {
  ask_id: string;
  /** Optional card heading shown for multi-question Asks. */
  title?: string;
  questions: AskQuestion[];
}

/** The user's reply to an Ask, mapping every offered question id to its answer. */
export interface AskAnswer {
  ask_id: string;
  answers: Record<string, QuestionAnswer>;
}

// ── Threads (docs/reference/threads.md): the store's snapshot as threads_snapshot and threads-snapshot carry it ──

export interface ThreadEntry {
  role: "agent" | "user" | "system";
  text: string;
  /** Epoch ms. */
  at: number;
}

export interface Thread {
  id: string;
  source: string;
  title: string;
  label?: string;
  state: "working" | "input-required" | "completed" | "failed";
  entries: ThreadEntry[];
  created_at: number;
  updated_at: number;
  /** The user marked the Thread read since the producer's last update. */
  read?: boolean;
  /** How many entries were ever appended; `entries` keeps only the newest 50. */
  entry_count: number;
}

/** A Thread the user attached to the main character's chat input, named the way `yui.threads.list` rows name it. */
export type AttachedThread = Pick<Thread, "id" | "source" | "title">;

export interface ThreadsSnapshot {
  revision: number;
  /** Newest `updated_at` first. */
  threads: Thread[];
}

// ─────────────────────────────────────────────────────────────────────────────
// ── Terminals: PTY shells the user and the backend share ──
// Mirrors the Rust serde camelCase structs in src-tauri/src/terminal/store.rs.
// ─────────────────────────────────────────────────────────────────────────────

/** Who a terminal belongs to: the user, or the preset that opened it. */
export type TerminalOwner = { kind: "user" } | { kind: "preset"; presetId: string };

export interface Terminal {
  /** "t1", "t2", … never reused while the app runs. */
  id: string;
  owner: TerminalOwner;
  /** The working directory the terminal opened in, `~`-shortened. */
  title: string;
  /** Epoch ms. */
  openedAt: number;
  /** null while running. */
  exitCode: number | null;
  /** The presetId holding Terminal access; null while none holds it. */
  access: string | null;
  /** First line of the holder's last write, trimmed; null until one. */
  lastCommand: string | null;
}

/** A preset's pending read or write on a terminal it has no access to — the Allow / Deny card. */
export interface AccessRequest {
  /** "r1", … */
  id: string;
  terminalId: string;
  presetId: string;
  kind: "read" | "write";
  /** Write only: the text to be written. */
  text: string | null;
  /** Epoch ms; no answer by then is a denial. */
  deadline: number;
}

export interface TerminalSnapshot {
  revision: number;
  terminals: Terminal[];
  requests: AccessRequest[];
}

/** A Skill command as a message's route carries it: the skill's name, the plugin that declares it (none for the built-in), and the text typed after the command, trimmed. */
export interface SkillCall {
  name: string;
  pluginId?: string;
  args: string;
}

/** A Skill command the pet window read for a turn: its name as typed after `/`, the skill's body as the host served it, and the text typed after the command. */
export interface SkillTurn {
  name: string;
  body: string;
  args: string;
}

/** A bundled guide doc the backend answers from. */
export type GuideKey = "controls" | "capabilities";

/** What Tier 1 or the Quit take realized for a gesture: the face and motion, or the aside spoken. */
export interface Reacted {
  /** The face the character showed. */
  face?: string;
  /** The motion the character played; absent when a held posture dropped it. */
  motion?: string;
  /** The aside the Quit take spoke and the user heard. */
  said?: string;
}

/** trigger envelope describing what fired this backend turn. */
export interface TriggerMeta {
  kind:
    | "user"
    | "schedule"
    | "proactive"
    | "signals"
    | "milestone"
    | "addressed"
    | "relation"
    | "focus"
    | "touch"
    | "moved"
    | "fell"
    | "menu"
    | "control"
    | "letter"
    | "window"
    | "noticed";
  /** user only: the in-app help button that asked, naming the guide that answers it. */
  guide?: GuideKey;
  /** user only: the unified chat window's recipient pick — one preset, or everyone. */
  mention?: "character" | "everyone";
  cue?: CueMeta;
  /** time_milestone.* — a once-per-day client clock fact. */
  milestone?: {
    name: string;
    local_time: string;
    /** first_activity only: the user's previous presence, epoch ms; null before the first record. */
    last_together?: number | null;
  };
  /** proactive only: Math.round(gap_ms / 60000). */
  idle_elapsed_min?: number;
  /** addressed.* — another open character's reply named this character through address_character. */
  addressed?: {
    from: string;
    text: string;
    ts: number;
    user_message?: string;
    /** The chain numbers the admission stamped: used since the user last spoke, the max it admitted under. */
    exchange?: { used: number; max: number };
  };
  /** relation.shift — her Relation toward the user crossed into another Attitude. */
  relation?: { from: Attitude; to: Attitude; direction: "rose" | "fell" };
  /** focus.ended — a Focus choice the user started ended by timer or End now. */
  focus?: {
    planned_min: number;
    elapsed_min: number;
    ended_early: boolean;
    /** The length of the break that started. */
    break_min: number;
  };
  /** focus.break_ended — the break after that Focus ran out. */
  focus_break_ended?: { planned_min: number };
  /** proactive.ui_resisted — the character playfully pushed away the user's click on a control. */
  ui_resisted?: { action: string };
  /** proactive.ui_quit_cancelled: the user put the Quit pill back while the character held it. */
  ui_quit_cancelled?: true;
  /** proactive.ui_control_changed — the user changed one of the character's controls. */
  ui_control_changed?: { control: ControlReactionKind; value: string };
  /** proactive.letter_thrown_away — the user threw away one of the character's letters. */
  letter_thrown_away?: {
    text: string;
    written_at: number;
    read_at: number | null;
    past: boolean;
  };
  /** proactive.window_kicked — the user opened the Settings window and the character kicked it aside. */
  window_kicked?: true;
  /** proactive.head_pat — the hold in whole seconds, at least 1. */
  duration_s?: number;
  /** proactive.dropped — the fall distance in screen points. */
  height_px?: number;
  /** proactive.dropped — what caught the fall. */
  landing?: { surface: "floor" | "window"; app?: string; window_title?: string };
  /** proactive.dropped — the user released the drag rather than a self-started fall. */
  by_user?: boolean;
  /** signals.* — an urgent delivery or a requested reminder fired the turn. */
  urgent?: boolean;
  /** signals.* — the groups waited in their buffer until this slot. */
  held_until_now?: boolean;
  /** What the local Tier 1 reaction or the Quit take realized for the gesture. */
  reacted?: Reacted;
  /** signals.batch / signals.urgent / signals.urgent_catchup / signals.time_sensitive — grouped opaque items forwarded from the /signals ingress. */
  signals?: SignalGroup[];
  /** proactive.noticed — a decision model picked a speaking reason for a moment. */
  noticed?: {
    reason: string;
    label: string;
    applies: string;
    /** What she does about it; blank prints nothing. */
    does: string;
    moment: "settle" | "came_back";
    /** The window now; absent from a stored context with titles removed. */
    window?: { app: string; title: string };
    earlier?: { app: string; title: string; day: string };
  };
  /** proactive.screen_* — a frontmost-app transition fired this turn. */
  screen?: {
    transition: "app_switched" | "long_session";
    /** The app switched to, or the app a long session measured; absent when the platform did not resolve it. */
    app?: string;
    from_app?: string; // app left behind; app_switched only
    from_dwell_min?: number; // minutes it held the foreground
    dwell_min: number; // current app's foreground minutes at fire time
  };
  /** Bundle only: the top member's own fire time, epoch ms. */
  at?: number;
  /** Bundle only: the other members that waited with it, in rank order. */
  waited?: WaitedItem[];
}

/** One member a bundle carried, projected like a trigger with its own fire time. */
export type WaitedItem = Pick<
  TriggerMeta,
  | "kind"
  | "cue"
  | "milestone"
  | "addressed"
  | "screen"
  | "noticed"
  | "idle_elapsed_min"
  | "relation"
  | "focus"
  | "focus_break_ended"
  | "ui_resisted"
  | "ui_quit_cancelled"
  | "ui_control_changed"
  | "letter_thrown_away"
  | "window_kicked"
  | "duration_s"
  | "height_px"
  | "landing"
  | "by_user"
  | "reacted"
  | "signals"
  | "urgent"
  | "held_until_now"
> & {
  /** Epoch ms of the member's own fire. */
  at: number;
};

/** How the last turn that tried to speak ended. */
export type TurnEnded = "complete" | "interrupted" | "failed";

export const BACKEND_EVENT_NAME = "backend";
/** The event names of a reminder the user asked for: a marked WebSocket frame, and a marked signal group. */
export const BACKEND_TIME_SENSITIVE_EVENT_NAME = "backend.time_sensitive";
export const SIGNALS_TIME_SENSITIVE_EVENT_NAME = "signals.time_sensitive";

/** Whether a line is a reminder the user asked for. */
export const isTimeSensitive = (identity: { event_name: string } | undefined): boolean =>
  identity?.event_name === BACKEND_TIME_SENSITIVE_EVENT_NAME ||
  identity?.event_name === SIGNALS_TIME_SENSITIVE_EVENT_NAME;

/** Whether a line is of a turn the backend started on its own, a reminder on the WebSocket included. */
export const isBackendLine = (eventName: string): boolean =>
  eventName === BACKEND_EVENT_NAME || eventName === BACKEND_TIME_SENSITIVE_EVENT_NAME;

export interface UtteranceIdentity {
  turn_id: string;
  event_name: string;
}

/** Whether two identities name one line; a reminder can share its turn id with that turn's own reply. */
export const isSameUtterance = (
  a: UtteranceIdentity | null | undefined,
  b: UtteranceIdentity,
): boolean => a?.turn_id === b.turn_id && a.event_name === b.event_name;

/** Whether a finished line played audio on the sink and whether any clip failed to synth or play. */
export interface PlaybackOutcome {
  played: boolean;
  failed: boolean;
}

/** One sentence of a line on the sink: its clip started (with its length), ended, or was skipped unheard. `sentence` is the index the pipeline gave it. */
export type SentencePlayback =
  | { sentence: number; type: "start"; durationMs: number }
  | { sentence: number; type: "end" | "skip" };

/** The last turn that tried to speak, as the client remembers it. */
export interface PreviousTurn {
  turn_id?: string;
  event_name: string;
  ended: TurnEnded;
  ts: number;
  /** Last 50 characters the user heard of a cut-off reply. */
  spoken?: string;
  /** First 50 characters of what that reply still owed. */
  unspoken?: string;
}

/** The attitudes, coldest first. A relation shift reads its direction and step count from this order. */
export const ATTITUDES = ["hostile", "cold", "neutral", "warm", "close"] as const;

/** A relation value's attitude: hostile ≤ -12, cold ≤ -4, warm ≥ 4, close ≥ 12, neutral between. */
export type Attitude = (typeof ATTITUDES)[number];

export const isAttitude = (v: unknown): v is Attitude =>
  typeof v === "string" && (ATTITUDES as readonly string[]).includes(v);

/** A crossing sent by the user relation slider for its preset. */
export interface RelationPreview {
  from: Attitude | "none";
  to: Attitude | "none";
}

/** How close a character is to the user: attitude warm or close is closer, cold or hostile is distant. */
export type Closeness = "closer" | "neutral" | "distant";

/** The closenesses that override the neutral clip, in config key order. */
export const CLOSENESS_OVERRIDES = ["closer", "distant"] as const satisfies readonly Closeness[];

/**
 * Flat system-message context object. Carries environment, screenshot meta (no data_url),
 * body state and trigger — never carries user utterance text.
 */
export interface ClientContext {
  env: {
    timestamp: string;
    timezone: string;
    /** Present once an OS frontmost sample exists; absent on unsupported platforms. */
    frontmost?: FrontmostState;
  };
  screenshot?: {
    enabled: boolean;
    source: ScreenSource;
    /** Captured window owner and title when a front_window capture succeeded. */
    window?: { app: string; title?: string };
    /** Reason no screenshot image is attached. */
    not_attached?: ScreenshotNotAttachedReason;
  };
  /** Populated on every turn; `standing` is the free-state posture. */
  body_state?: StateBody;
  /** Whether her voice can speak and whether the reply bubble shows; absent when no reader is wired. */
  output?: OutputState;
  /** Present while a Rest, a Focus or an active-hours off span holds the character's own turns. */
  do_not_disturb?: {
    kind: "rest" | "focus" | "off_span";
    /** When the user started it; absent for an off span and a Rest with no recorded start. */
    since?: number;
    /** The local wall-clock end, HH:MM; absent when it has none. */
    ends_local?: string;
    /** The rows yui.waiting lists during a Focus; absent when none. */
    waiting?: number;
    /** During a Focus, whether her replies are spoken or only written in the bubble; absent when the Focus leaves her voice on but it cannot speak. */
    replies?: "written" | "spoken";
  };
  /** The switchable in-app tools the window declares, in declaration order, switch state read this turn. */
  tool_switches?: { id: string; on: boolean }[];
  /** Present only when the last turn that tried to speak ended `interrupted` or `failed`. */
  previous?: PreviousTurn;
  /** Lines other open characters exchanged with the user since this character last heard them; absent when none. */
  overheard?: {
    preset: string;
    name: string;
    entries: { role: "user" | "assistant"; text: string; ts: number }[];
  }[];
  /** This character's relation toward each target the backend has rated; absent when none. */
  relations?: {
    /** `user` or the other preset's name. */
    target: string;
    attitude: Attitude;
    /** The last accepted change; 0 with an empty `why` when the record has no logged change. */
    delta: number;
    why: string;
    at: number;
    note?: string;
  }[];
  /** This character's Mood in force; absent while the Mood switch is off or the Mood decayed under its floor. */
  mood?: MoodFact;
  /** The open letters, newest first, read this turn; absent when none is open. */
  letters?: { text: string; written_at: number; read_at: number | null }[];
  /** The day the character first met the user and the calendar day count; absent until a first meeting. */
  together?: { first_met_on: string; day: number };
  /** The other open presets' names as the tools accept them, read this turn; absent when none. */
  open_characters?: string[];
  /** The waiting Threads, read this turn; main's window only. */
  threads_waiting?: { total: number; by_source: Array<{ source: string; count: number }> };
  /** The Threads the user attached to this turn's message; main's window only, on that turn only. */
  threads_attached?: AttachedThread[];
  /** The dropped files and folders the user sent with this message, readable from this turn on; that turn only. */
  files_attached?: AttachedFile[];
  /** The Skill command the user ran with this message, and the text typed after its name; user turns only. */
  skill?: SkillTurn;
  trigger: TriggerMeta;
}

// ─────────────────────────────────────────────────────────────────────────────
// Endpoint config
// ─────────────────────────────────────────────────────────────────────────────

/** TTS engines YUI speaks to. */
export type TtsProviderName = "irodori" | "openai" | "fish" | "qwen3-tts" | "style-bert-vits2";

/**
 * configs/endpoints.json. The three base URLs (chat/stt/tts) are separate processes.
 * Every service address is optional: `""` means "not configured" — STT/TTS stay off and a
 * chat turn fails with `not_configured` instead of reaching the network.
 */
export interface EndpointsConfig {
  /**
   * Backend agent API root (example: `http://localhost:8643/v1`). The OpenAI SDK appends `/chat/completions`
   * after this, so this is the root including `/v1` (streamChat uses only this value as baseURL). `""` = not configured.
   */
  chat_base_url: string;
  /**
   * System nudge a preset with no card sends as its first system message (config-driven, not hard-coded).
   * Encourages use of the generate_express tool (emotion_id/motion_id/voice). Omitted if not set.
   */
  chat_instructions?: string;
  /**
   * Chat model ID (the request's `model` parameter), as served by the backend's `/v1/models`.
   * Model ID is under config ownership (not hard-coded). If not set, streamChat omits model —
   * backends that require model may return 4xx.
   */
  chat_model?: string;
  /**
   * Chat protocol for YUI to use: "chat_completions" sends the history on every turn, "websocket"
   * keeps one persistent WebSocket to `<chat_base_url>/ws` and lets the backend speak first
   * (see docs/reference/websocket-transport.md). Unset means the bundled value, else "chat_completions".
   */
  chat_api?: ChatApi;
  /** Separate ASR service (OpenAI-compatible) → /audio/transcriptions. `""` = STT off. */
  stt_base_url: string;
  /** /audio/transcriptions `model`. Omitted from the request when unset. */
  stt_model?: string;
  /** /audio/transcriptions `language` (ISO-639-1, e.g. "ja"). Unset or "auto" = omitted, so the server detects it. */
  stt_language?: string;
  /** TTS server root, without `/v1` (a trailing `/v1` is dropped) — the synth appends `/v1/audio/speech`. `""` = TTS off. */
  tts_base_url: string;
  /** Which TTS engine sits at tts_base_url; it decides the request shape and the voice list. Unset = `irodori`. */
  tts_provider?: TtsProviderName;
  /** /v1/audio/speech `model`. Must match the name the TTS server (or provider) knows. */
  tts_model?: string;
  /** Default speaker id, used until the user picks another in the panel. */
  tts_speaker?: string;
  /** Synthesis concurrency limit. Default 1 (serial) — applied by consumer (tts-pipeline), not loader. */
  tts_max_inflight?: number;
  /** The Fish Audio voice the Voice tab's voice step adds for each app language. */
  tts_default_voices?: Record<"en" | "ja" | "ko", { id: string; name: string }>;
  /** Maximum context token count for the active chat model. */
  chat_model_context_window?: number;
}

/** A Character menu pick the playful gate may resist once per menu open. */
export const RESISTIBLE_ACTIONS = ["step_aside", "turn-off", "rest", "reset"] as const;

export type ResistibleAction = (typeof RESISTIBLE_ACTIONS)[number];

export function isResistibleAction(v: unknown): v is ResistibleAction {
  return (RESISTIBLE_ACTIONS as readonly unknown[]).includes(v);
}

/** The closed set of control changes the control trigger family renders. */
export const CONTROL_REACTION_KINDS = [
  "voice_muted",
  "pace_less",
  "click_through",
  "body_swapped",
  "speech_stopped",
] as const;

export type ControlReactionKind = (typeof CONTROL_REACTION_KINDS)[number];

export function isControlReactionKind(v: unknown): v is ControlReactionKind {
  return (CONTROL_REACTION_KINDS as readonly unknown[]).includes(v);
}

// ─────────────────────────────────────────────────────────────────────────────
// ── Client-only geometry (window-sit perch) ──
// Outside backend contract — pure render input not carried in generate_express / ControlEnvelope.
// ─────────────────────────────────────────────────────────────────────────────

/** A point in global screen coordinates (points, top-left origin). */
export interface ScreenPoint {
  x: number;
  y: number;
}

/** A rectangle in global screen coordinates (points, top-left origin). */
export interface ScreenRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** An on-screen window (matches the Rust `list_windows()` / `WindowAtPoint` payload, points). */
export interface WindowRect extends ScreenRect {
  name: string | null;
  ownerName: string | null;
  pid: number;
  /** kCGWindowNumber — stable window identity used to track the perched window across the stack. */
  windowNumber: number;
  /** The Tauri label when `list_windows` kept and named this YUI window; null for foreign windows. */
  ownLabel: string | null;
}
