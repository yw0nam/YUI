import type { ReactionMarkId } from "../../../contract";

/** A single selectable VRM (model-swap manifest entry). */
export interface AvatarOption {
  /** Stable key (e.g. "carlotta"). Used to persist selection state. */
  id: string;
  /** Display name (e.g. "Carlotta"). */
  label: string;
  /** Same meaning as vrm_url — vite path or absolute URL. */
  url: string;
  /** "user" = imported via the OS file picker, "file" = external path declared in the config file. Unknown when unset. */
  source?: "bundled" | "file" | "user";
}

export interface TapConfig {
  spam_count: number;
  spam_window_ms: number;
  region_radius_frac: number;
  region_motions: { head: string; chest: string; hips: string };
  /** Per region-motion id, the motion id to play instead at a non-neutral closeness. */
  closeness_motions?: Record<string, { closer?: string; distant?: string }>;
  bored_cue: { label: string; context?: string };
  /** Emotion applied alongside the region motion. Absent region → motion only. */
  region_emotions?: { head?: string; chest?: string; hips?: string };
  /** Per region, the emotion to show instead at a non-neutral closeness. */
  closeness_emotions?: Partial<
    Record<"head" | "chest" | "hips", { closer?: string; distant?: string }>
  >;
  /** Reaction mark shown on a touch of each region. */
  region_marks?: Partial<Record<"head" | "chest" | "hips", ReactionMarkId>>;
  /** Per region, the reaction mark to show instead at a non-neutral closeness. */
  closeness_marks?: Partial<
    Record<"head" | "chest" | "hips", { closer?: ReactionMarkId; distant?: ReactionMarkId }>
  >;
  /** Reaction mark shown when taps trip the spam streak. */
  spam_mark?: ReactionMarkId;
  /** Touch speech cue handed to the backend on a region tap. Absent region → no candidate. */
  region_cues?: {
    head?: { label: string; context?: string };
    chest?: { label: string; context?: string };
    hips?: { label: string; context?: string };
  };
  /** Cooldown (ms) shared by all touch speech candidates. */
  touch_cue_cooldown_ms: number;
  /** The face hold (ms): how long a tap, pat, Thread reaction or speechless cue face stays before it is given back. */
  touch_emotion_hold_ms: number;
  /** Press duration (ms) on the head region before a tap becomes a pat. */
  pat_hold_ms: number;
}

export interface PeekConfig {
  side_out_frac: number;
  side_in_frac: number;
  inset_frac: number;
  mirror_side: "left" | "right" | "none";
}

/** Ambient floor-stroll knobs. Distances and the floor tolerance are screen points. */
export interface WalkConfig {
  /** Shortest gap between stroll attempts. */
  interval_min_ms: number;
  /** Longest gap between stroll attempts. */
  interval_max_ms: number;
  /** Shortest stroll, before work-area clamping. */
  distance_min_px: number;
  /** Longest stroll, before work-area clamping. */
  distance_max_px: number;
  /** How far the window bottom may sit from the work-area bottom and still count as grounded. */
  floor_tolerance_px: number;
}

/** Ambient stroll knobs for a drag-origin window-top perch. */
export interface PerchWalkConfig {
  dwell_min_ms: number;
  dwell_max_ms: number;
  distance_min_px: number;
  distance_max_px: number;
  edge_margin_frac: number;
  /** Height difference within which a neighbouring window top is one ledge with the host's. */
  level_tolerance_px: number;
}

/** Fall dynamics and the surfaces a fall stops on. Distances and speeds are screen points. */
export interface FallConfig {
  /** Downward acceleration while the character falls. */
  gravity_px_s2: number;
  /** Terminal velocity the descent never exceeds. */
  max_speed_px_s: number;
  /** A drop shorter than this fraction of the on-screen character height snaps instead of falling. */
  min_drop_frac: number;
  /** Cooldown (ms) between drop speech candidates. */
  cue_cooldown_ms: number;
  /** Standing room either side of the fall a window top needs to catch it, in character widths. */
  land_room_frac: number;
  /** Chance a perched stroll with no jumpable neighbour walks off the edge instead. */
  step_off_probability: number;
}

export interface DescendConfig {
  /** Chance a stroll on a segment with a descent edge walks to that edge and descends. */
  chance: number;
  /** Chance the descent climbs down the lower screen's edge; otherwise she steps off and falls. */
  climb_down_chance: number;
}

/** Ambient window-climb knobs. Fractions are multiples of the on-screen character height. */
export interface ClimbConfig {
  /** Shortest gap between climb attempts. */
  interval_min_ms: number;
  /** Longest gap between climb attempts. */
  interval_max_ms: number;
  /** Shortest sit before the character climbs back down. */
  perch_dwell_min_ms: number;
  /** Longest sit before the character climbs back down. */
  perch_dwell_max_ms: number;
  /** Tallest climbable window, as a multiple of the character height. */
  max_height_frac: number;
  /** How far the character drops onto the wall during the hang transition. */
  hang_frac: number;
  /**
   * Hand reach off the wall on the way up: how far outside a window's face the character
   * stands to climb it, so the body clears the edge instead of straddling it. Twice this
   * is the width of the column beside the edge that must be clear of windows in front.
   */
  wall_offset_frac: number;
  /** The same reach on the way down; the descent clips hang the body further off the wall. */
  descent_wall_offset_frac: number;
  /** Shortest walk in along the window's top edge before she sits, from the corner. */
  ledge_walk_min_frac: number;
  /** Longest such walk. Clamped at run time to keep the seat on the window. */
  ledge_walk_max_frac: number;
}

/** Window-to-window jump knobs. Height fractions are multiples of the character height. */
export interface JumpConfig {
  /** Chance a planned perch stroll becomes a jump when an eligible neighbour exists. */
  probability: number;
  /** How far above the host's top a neighbour's top may sit and still be reachable. */
  height_up_max_frac: number;
  /** How far below it. */
  height_down_max_frac: number;
  /** Widest gap she will clear, as a multiple of the character's own width. */
  gap_max_width_frac: number;
  /** How far above the higher of the two tops the arc peaks. */
  apex_lift_frac: number;
  /** Point in the clip where the feet leave the host, as a fraction of its length. */
  takeoff_frac: number;
  /** Point in the clip where they reach the neighbour. */
  land_frac: number;
  /**
   * How long a flight may run before it is abandoned. The clip paces the arc, so a clip
   * that never becomes measurable would otherwise leave her hanging for good.
   */
  flight_timeout_ms: number;
}

/** Authored label for one instant-reply gesture speech candidate. context is optional user-authored intent. */
export interface GestureCueConfig {
  label: string;
  context?: string;
}

/** Instant-reply gesture speech cues — drag-hold / window-sit / peek / drop. */
export interface GestureCuesConfig {
  drag_held: GestureCueConfig;
  window_sit: GestureCueConfig;
  peek: GestureCueConfig;
  dropped: GestureCueConfig;
}

/** Full-body fit-to-bounds camera knob. */
export interface FramingConfig {
  /** Padding around the model bounds, as a fraction of the fitted size. */
  margin: number;
  /** Vertical field of view (degrees) the fit solves against. */
  fov: number;
}

/** Click-through hit-test knob. */
export interface HitTestKnobs {
  /** How far outside the character the cursor may sit and still hold the window interactive. */
  hysteresis_margin_px: number;
  /** Gap between cursor reads, shared by the click-through check and gaze. */
  poll_interval_ms: number;
  /** Agreeing samples needed before the click-through state flips. */
  debounce_samples: number;
  /** Alpha (0, 1] a rendered pixel must reach to count as the character. */
  alpha_threshold: number;
}

/** Cursor gaze-tracking angles (degrees) and damping. */
export interface GazeKnobs {
  /** No tracking within this eccentricity (degrees). */
  deadDeg: number;
  /** Eyes reach full tracking by here; head starts recruiting past it (degrees). */
  headEngageDeg: number;
  /** Beyond this the character disengages — can't crane the neck around (degrees). */
  disengageDeg: number;
  /** Degrees of gaze rotation per window-width of cursor offset from the head's screen position. */
  sensitivity: number;
  /** Max head-bone yaw (degrees). */
  maxHeadYaw: number;
  /** Max head-bone pitch (degrees). */
  maxHeadPitch: number;
  /** Max eye yaw/pitch (degrees). */
  eyeMaxDeg: number;
  /** Fraction of the head rotation taken by the head bone; the rest goes to neck. */
  headNeckSplit: number;
  /** Exponential damping rate (1/s) for k = 1-exp(-smooth·dt). */
  smooth: number;
  /** Shortest wait between saccades (seconds). */
  saccadeMinS: number;
  /** Longest wait between saccades (seconds). */
  saccadeMaxS: number;
  /** Largest rest saccade yaw offset (degrees). */
  saccadeYawDeg: number;
  /** Largest rest saccade pitch offset (degrees). */
  saccadePitchDeg: number;
  /** Largest saccade offset on both axes while a target is tracked (degrees). */
  saccadeTrackedDeg: number;
  /** Exponential damping rate (1/s) for the saccade offset. */
  saccadeSmooth: number;
  /** Gaze-target jump in one step that counts as a gaze shift (degrees). */
  shiftDeg: number;
}

/** Ambient at-rest liveliness timing, amplitudes (degrees), and clip attenuation. */
export interface LivelinessKnobs {
  /** Median seconds between blinks. */
  blink_median_s: number;
  /** Spread (sigma) of the log-normal blink interval. */
  blink_sigma: number;
  /** Shortest blink interval, seconds. */
  blink_min_s: number;
  /** Longest blink interval, seconds. */
  blink_max_s: number;
  /** Eyelid close time, ms. */
  blink_close_ms: number;
  /** Time the lids stay closed, ms. */
  blink_hold_ms: number;
  /** Eyelid open time, ms. */
  blink_open_ms: number;
  /** Chance a blink is followed by a second one. */
  double_blink_chance: number;
  /** Shortest gap before a double blink, ms. */
  double_blink_gap_min_ms: number;
  /** Longest gap before a double blink, ms. */
  double_blink_gap_max_ms: number;
  /** Cooldown after a gaze-shift blink, ms. */
  gaze_shift_blink_cooldown_ms: number;
  /** Breathing cycle, seconds. */
  breath_period_s: number;
  /** Breathing amplitude, degrees. */
  breath_deg: number;
  /** Share of the breath rotation taken by the spine. */
  breath_spine_share: number;
  /** Shortest sway period, seconds. */
  sway_min_period_s: number;
  /** Longest sway period, seconds. */
  sway_max_period_s: number;
  /** Head yaw amplitude in degrees; its sway shape peaks at 1, so the visible peak is this value. */
  sway_head_yaw_deg: number;
  /** Head pitch amplitude in degrees; its sway shape peaks at 1, so the visible peak is this value. */
  sway_head_pitch_deg: number;
  /** Head roll amplitude in degrees; its sway shape peaks at 0.5, so the visible peak is half this. */
  sway_head_roll_deg: number;
  /** Spine pitch amplitude in degrees; its sway shape peaks at 0.6, so the visible peak is 0.6 of it. */
  sway_spine_pitch_deg: number;
  /** Spine roll amplitude in degrees; its sway shape peaks at 0.6, so the visible peak is 0.6 of it. */
  sway_spine_roll_deg: number;
  /** Shortest wait between look-arounds, seconds. */
  look_min_s: number;
  /** Longest wait between look-arounds, seconds. */
  look_max_s: number;
  /** Shortest hold on a look target, seconds. */
  look_hold_min_s: number;
  /** Longest hold on a look target, seconds. */
  look_hold_max_s: number;
  /** Look-around yaw range, degrees. */
  look_yaw_deg: number;
  /** Look-around pitch range, degrees. */
  look_pitch_deg: number;
  /** Exponential damping rate (1/s) for the look offset. */
  look_smooth: number;
  /** Shortest sentence-start nod, degrees. */
  accent_nod_min_deg: number;
  /** Longest sentence-start nod, degrees. */
  accent_nod_max_deg: number;
  /** Shortest sentence-start tilt, degrees. */
  accent_tilt_min_deg: number;
  /** Longest sentence-start tilt, degrees. */
  accent_tilt_max_deg: number;
  /** Shortest sentence-start accent, ms. */
  accent_min_ms: number;
  /** Longest sentence-start accent, ms. */
  accent_max_ms: number;
  /** Shortest gap between sentence-start accents, ms. */
  accent_cooldown_ms: number;
  /** Time for a clip-attenuation weight to reach its target, ms. */
  clip_ramp_ms: number;
  /** Breath weight while a oneshot or reactive clip plays. */
  clip_breath_weight: number;
}

/** Conversation attention gaze angles (degrees), timings (seconds) and roll damping. */
export interface AttentionKnobs {
  /** Head roll while the user types, degrees. */
  composing_roll_deg: number;
  /** Exponential damping rate (1/s) for the composing head roll. */
  roll_smooth: number;
  /** How long a listening aversion lasts, seconds. */
  listening_avert_s: number;
  /** Gap between listening aversions, seconds. */
  listening_avert_gap_s: number;
  /** Shortest gap between listening nod signals, seconds. */
  listening_nod_min_s: number;
  /** Longest gap between listening nod signals, seconds. */
  listening_nod_max_s: number;
  /** Smallest waiting aversion yaw magnitude, degrees. */
  waiting_avert_yaw_min_deg: number;
  /** Largest waiting aversion yaw magnitude, degrees; a step at or above gaze.shiftDeg starts a gaze-shift blink. */
  waiting_avert_yaw_max_deg: number;
  /** Smallest waiting aversion pitch upward, degrees. */
  waiting_avert_pitch_min_deg: number;
  /** Largest waiting aversion pitch upward, degrees. */
  waiting_avert_pitch_max_deg: number;
  /** Shortest waiting aversion hold, seconds. */
  waiting_hold_min_s: number;
  /** Longest waiting aversion hold, seconds. */
  waiting_hold_max_s: number;
  /** Length of the pass toward the user between waiting holds, seconds. */
  waiting_front_s: number;
  /** Shortest speaking aversion duration, seconds. */
  speaking_avert_min_s: number;
  /** Longest speaking aversion duration, seconds. */
  speaking_avert_max_s: number;
  /** Shortest gap between speaking aversions, seconds. */
  speaking_avert_gap_min_s: number;
  /** Longest gap between speaking aversions, seconds. */
  speaking_avert_gap_max_s: number;
  /** How long gaze stays on the user after speech ends, seconds. */
  speaking_linger_s: number;
  /** Smallest speaking and listening aversion yaw magnitude, degrees. */
  avert_yaw_min_deg: number;
  /** Largest speaking and listening aversion yaw magnitude, degrees. */
  avert_yaw_max_deg: number;
  /** Largest downward speaking and listening aversion pitch, degrees. */
  avert_pitch_down_deg: number;
}

/** One Entry set: the backend emotions it answers and the entry clips it picks from. */
export interface EntrySet {
  emotions: string[];
  clips: string[];
}

/** An entry clip played with her hips pinned beyond her window's right edge. */
export interface EdgeEntry {
  /** Inset past the edge, as a fraction of her height. */
  inset: number;
  /** Play time (ms) after which she returns to idle; absent, the clip plays to its end. */
  play_ms?: number;
}

/** Her travel onto the settings stage and back, and her entry on it. */
export interface StageConfig {
  /** Shortest carry (ms). */
  carry_ms: number;
  /** Extra carry time (ms) a carry reaches at `carry_full_pt`. */
  carry_extra_ms: number;
  /** Distance (logical pt) at which a carry takes its full time; a longer move vanishes and appears. */
  carry_full_pt: number;
  /** Entry sets by name; an emotion in no set takes `plain`. */
  entry_sets: Record<string, EntrySet> & { plain: EntrySet };
  /** Entry clips that play pinned at her window's right edge, by motion id. */
  edge_entries: Record<string, EdgeEntry>;
  /** Time (ms) the edge pin takes to ease back to the centre. */
  edge_release_ms: number;
  /** Time (ms) her window holds still after she is picked up. */
  pickup_hold_ms: number;
}

/** Launch bottom-edge Entrance staging knobs. */
export interface EntranceConfig {
  wide_width_ratio: number;
  wide_height_ratio: number;
  peek_zoom: number;
  clip_floor_y: number;
}

/** Playful reactions knobs: menu resistance, control reaction, Look-away and window kick cooldowns, and the idle push timing. */
export interface PlayfulConfig {
  /** Cooldown (ms) between menu resistances. */
  resist_cooldown_ms: number;
  /** Cooldown (ms) of each control reaction kind. */
  control_reaction_cooldown_ms: number;
  /** Cooldown (ms) between Look-aways. */
  look_away_cooldown_ms: number;
  /** Cooldown (ms) between Settings window kicks. */
  window_kick_cooldown_ms: number;
  /** Shortest and longest wait, in minutes, between idle pushes. */
  window_push_wait_min: [number, number];
  /** Idle time (ms) without input before an idle push. */
  window_push_idle_ms: number;
}

/** configs/avatar.json — VRM to load (renderer input). */
export interface AvatarConfig {
  /** vite dev static-serving path (`/vrms/*.vrm`) or absolute URL. Default selection. */
  vrm_url: string;
  /** List of selectable VRMs. Absent → vrm_url is the single model. */
  available?: AvatarOption[];
  /** Full-body fit-to-bounds camera knob. */
  framing: FramingConfig;
  /** Click-through hit-test knob. */
  hit_test: HitTestKnobs;
  /** Tap reaction knobs. */
  tap: TapConfig;
  /** Side-peek geometry and mirroring knobs. */
  peek: PeekConfig;
  /** Ambient floor-stroll knobs. */
  walk: WalkConfig;
  /** Ambient stroll knobs for a drag-origin window-top perch. */
  perch_walk: PerchWalkConfig;
  /** Drag-release fall knobs. */
  fall: FallConfig;
  /** Upper-to-lower monitor descent choices. */
  descend: DescendConfig;
  /** Ambient window-climb knobs. */
  climb: ClimbConfig;
  /** Window-to-window jump knobs. */
  jump: JumpConfig;
  /** Settings-stage travel and staying knobs. */
  stage: StageConfig;
  /** Launch bottom-edge entrance staging knobs. */
  entrance: EntranceConfig;
  /** Drag-hold instant-reply threshold (ms) — proactive.drag_held fires once a drag has been held this long. */
  drag_hold_ms: number;
  /** Instant-reply gesture speech cues (drag-hold / window-sit / peek / drop). */
  gesture_cues: GestureCuesConfig;
  /** Cursor gaze-tracking knob. */
  gaze: GazeKnobs;
  /** Playful menu resistance and control reactions. */
  playful: PlayfulConfig;
  /** Ambient at-rest liveliness knobs. */
  liveliness: LivelinessKnobs;
  /** Conversation attention knobs. */
  attention: AttentionKnobs;
}
