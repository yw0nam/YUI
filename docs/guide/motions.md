---
description: "Every motion YUI's character can play, its playback policy and its source clip, and how to add your own .vrma clips."
---

# Motion catalog

This page lists every motion id in [`configs/motions.json`](https://github.com/yw0nam/YUI/blob/main/configs/motions.json): its playback policy, and the source clip it comes from. Keep it in sync with the registry; to add one, follow [Add a motion](add-a-motion.md).

The backend agent picks from the motions in the [agent vocabulary](#agent-vocabulary) through `generate_express`'s `motion_id`. The client plays the rest on its own:

- the ambient baseline
- the pickup and pat reactions
- the stroll
- the jump
- the fall chain
- the climb chain
- the seat transitions
- the thinking pose
- the perch states
- the co-speech gestures

Each family has a sub-section under [Top-level motions](#top-level-motions); sources and the client-side switches sit below the catalog. A user adds their own `.vrma` clips from the app as [custom motions](#custom-motions).

## Naming convention

A motion id is named for the emotion or state it expresses, with a few patterns:

| pattern | usage |
|---|---|
| default, `{emotion}` | the bare emotion or state: `happy`, `laugh`, `embarrassed`, `sheepish`, `calm` |
| indexed, `{emotion}_NN` | when several clips express the same id, suffix a zero-padded number (`idle_01`, `dance_13`, `sit_01`) |
| descriptive exception | motions whose action or pose is itself the clearest identifier keep that descriptive name instead of an emotion label: `idle`, `drag`, `head_pat`, `peek`, `window_sit`, `thinking`, `walk`, `jump`, `climb_up`, `climb_down`, `dance` |

## Top-level motions

`idle`, `window_sit`, `dance`, `talk`, `peace` and `shy` are single registry entries with a `variants[]` list and `variant_policy: "random"`, so each trigger plays a random variant (immediate repeat avoided). The character-facing id is the pool id; individual variant files are not separate registry entries.

| id | kind | loop | policy | source clip | ~len |
|---|---|---|---|---|---|
| `idle` | ambient | yes (cycle) | Ambient baseline: a random pool per [closeness](#idle-pools-per-closeness); the neutral pool is `calm.vrma` and three `idle_*` variants. `pingpong: true` with `loop_cycles: [1, 3]`: each variant plays forward↔reverse a random 1 to 3 round trips, then rotates to a fresh variant. | PET_POSE / PET_IDLE / PET_MISC | — |
| `drag` | reactive | yes | Pickup reaction while the window is being dragged. | PET_MISC/PET_DRAGGING | — |
| `head_pat` | reactive | yes | Head-pat reaction, held for as long as the press stays on the head region. `pingpong: true` (single variant): plays forward↔reverse continuously until the release clears it. `broker_publish: false`. Reuses `idle_10.vrma` as the pat loop. | PET_IDLE/PET_IDLE_10 | 11.0s |
| `head_pat_closer` | reactive | yes | The `head_pat` loop at closeness `closer`, with `head_pat`'s policy. Loops `idle_14.vrma`. `broker_publish: false`. | 八ツ橋まろん `Idle` | 3.3s |
| `head_pat_distant` | reactive | yes | The `head_pat` loop at closeness `distant`, with `head_pat`'s policy. Loops `suneru.vrma`. `broker_publish: false`. | necocoya `06_suneru` | 4.2s |
| `falling` | reactive | yes | Falling loop, held for the whole descent to the surface below. `broker_publish: false`. | Mixamo "Falling_2" | 2.78s |
| `landing` | oneshot | no | Touchdown at the end of a fall. A fall that came down on a window top takes its seat once this clip hands the body back. `broker_publish: false`. | Mixamo "Falling_and_landing" | 7.18s |
| `climb_up` | reactive | yes | Wall-climb loop held for the length of an ascent. `root_lock_y: true`, so the window carries the rise (see [Climb chain](#climb-chain)). `broker_publish: false`. | Mixamo "Climbing Up Wall" | 1.98s |
| `climb_up_done` | oneshot | no | Ends an ascent onto the ledge. `root_lock_y: true`: the window follows the clip's own rise, leaving the feet on the window's top edge. `broker_publish: false`. | Mixamo "Climbing To Top" | 4.0s |
| `climb_down` | reactive | yes | Wall-descent loop held for the length of a descent. `root_lock_y: true`: the window follows the clip's own ~1.05 m per cycle. `broker_publish: false`. | Mixamo "Climbing Down Wall" | 2.0s |
| `climb_down_landing` | oneshot | no | Touchdown at the end of a descent. `root_lock_y: true`: the window follows the clip's own ~0.24 m drop onto the work-area floor. `broker_publish: false`. | Mixamo "Climbing Down_landing" | 1.38s |
| `happy` | oneshot | no | — | PET_MISC/PET_HAPPY | — |
| `laugh` | oneshot | no | — | PET_MISC/PET_LAUGHING | — |
| `embarrassed` | oneshot | no | — | PET_MISC/PET_SHY_POINT | — |
| `guide` | oneshot | no | She points with an open palm. A caller that asks for it to keep its last frame holds the point until it lets go, as her Ask window's opening does for every card, a break-off included; it plays mirrored when that window sits on her screen right. `broker_publish: false`. | Bandai Namco Research `guide` (normal), trimmed | 1.4s |
| `body_tap` | oneshot | no | The chest and hips tap clip: `embarrassed.vrma` at closeness `neutral`. `broker_publish: false`. | PET_MISC/PET_SHY_POINT | — |
| `body_tap_closer` | oneshot | no | The chest and hips tap clip at closeness `closer`: `shy_02.vrma`. `broker_publish: false`. | necocoya `14_tere2` | 6.5s |
| `body_tap_distant` | oneshot | no | The chest and hips tap clip at closeness `distant`: `suneru.vrma`. `broker_publish: false`. | necocoya `06_suneru` | 4.2s |
| `sheepish` | oneshot | no | — | PET_POSE/PET_POSE_2 | 6.8s |
| `calm` | oneshot | no | — | PET_POSE/PET_POSE_3 | 5.0s |
| `talk` | oneshot | no | Co-speech gesture: at about half of the spoken sentences with no motion cue, and none under reduced motion, the client plays a random clip from this pool over `calm` while she stands free and no other motion plays. Priority 50, `broker_publish: false`. | Authored (YUI) | — |
| `peek` | state | yes (cycle) | Held while side-perched. The clip mirrors on its configured side. `crossfade_loop: true`: the clip clamps on its last frame and crossfades back to frame 0 (`fade_ms: 700`) each loop, hiding the wrap seam. `broker_publish: false`. | PET_HIDING/PET_HIDE | 14.0s |
| `thinking` | state | yes | Looping thinking clip, played by the client while it waits for her reply (see [Thinking](#thinking)). `pingpong: true` (single variant), priority 50. `broker_publish: false`. Purchased asset at `public/purchased_motions/thinking.vrma`; falls back to `thinking_free` (`idle_04`) when absent. | もいらんど thinking | — |
| `thinking_free` | state | yes | Free stand-in for `thinking` when the purchased clip is absent: the `idle_04` clip under the same policy. `pingpong: true` (single variant), priority 50. `broker_publish: false`. | UPDATE_2/PET_IDLE_UPDATE2_03 | 11.4s |
| `sulk` | oneshot | no | — | necocoya EmoteSet_Free_v130 / `06_suneru` | 4.2s |
| `hi_01` | oneshot | no | — | necocoya EmoteSet_Free_v130 / `01_tefuri1` | 5.5s |
| `hi_02` | oneshot | no | — | necocoya EmoteSet_Free_v130 / `01_tefuri3` | 5.8s |
| `idle_10` | oneshot | no | The `idle_10.vrma` clip played once, a Settings stage entry clip. `broker_publish: false`. | PET_IDLE/PET_IDLE_10 | 11.0s |
| `bow` | oneshot | no | — | necocoya EmoteSet_Free_v130 / `02_ojigi` | 7.5s |
| `excited` | oneshot | no | — | necocoya EmoteSet_Free_v130 / `03_ukiuki` | 6.0s |
| `banzai` | oneshot | no | — | necocoya EmoteSet_Free_v130 / `04_banzai` | 7.0s |
| `peace` | oneshot | no | Random pool. | necocoya EmoteSet_Free_v130 / `05_peace1`, `06_peace2` | 6.8s / 6.5s |
| `flustered` | oneshot | no | — | necocoya EmoteSet_Free_v130 / `04_hawawa` | 8.3s |
| `startled` | oneshot | no | — | necocoya EmoteSet_Free_v130 / `05_obie` | 3.5s |
| `stretch` | oneshot | no | — | necocoya EmoteSet_Free_v130 / `07_akubi` | 9.6s |
| `gaow` | oneshot | no | — | necocoya EmoteSet_Free_v130 / `07_gaow` | 5.0s |
| `peek_in` | oneshot | no | — | necocoya EmoteSet_Free_v130 / `08_hyokkori` | 14.0s |
| `orz` | oneshot | no | — | necocoya EmoteSet_Free_v130 / `10_orz` | 5.3s |
| `shy` | oneshot | no | Random pool. | necocoya EmoteSet_Free_v130 / `13_tere1`, `14_tere2` | 6.5s / 6.5s |
| `sleep` | oneshot | no | — | necocoya EmoteSet_Free_v130 / `17_sleep` | 10.0s |
| `walk` | reactive | yes | Played by the client during an ambient stroll (see [Walk](#walk)). Priority 45. `broker_publish: false`. | Mixamo Walking | 1.27s |
| `jump` | oneshot | no | Played once when a perched stroll crosses a height difference or a gap to an adjacent window's top (see [Jump](#jump)). Priority 45. `broker_publish: false`. | Mixamo "Jump" | 1.6s |
| `window_sit` | state | yes | Held window-perch (see [Perch states](#perch-states)). `broker_publish: false`. Engaged on every seat entry. | PET_SITTING/* | — |
| `dance` | oneshot | no | Random dance pool (see below). | PET_DANCING/* | — |
| `tool_pull` | oneshot | no | Pulls a tool panel from her side in front of her. Priority 60, `interrupt_policy: ignore`, `broker_publish: false`. Plays mirrored for a left-handed character. | Authored (YUI) | 1.17s |
| `tool_tap` | reactive | yes | Loops while she holds a tool panel. Priority 60, `interrupt_policy: ignore`, `broker_publish: false`. Plays mirrored for a left-handed character. | Authored (YUI) | 3.6s |
| `tool_push` | oneshot | no | Pushes a held tool panel back toward the ring. Priority 60, `interrupt_policy: ignore`, `broker_publish: false`. Plays mirrored for a left-handed character. | Authored (YUI) | 1.4s |
| `tool_puzzled` | reactive | yes | Puzzled at a tool panel: two taps, a head tilt, quick fingertip pokes, folded arms and a pondering tilt, in beats ending at f46, f96, f140 and f216. Priority 60, `interrupt_policy: ignore`, `broker_publish: false`. Plays mirrored for a left-handed character. | Authored (YUI) | 7.2s |
| `tool_solved` | oneshot | no | Gets it: a raised finger, five fast taps and three slow, firm taps, then a satisfied pose; ends in the tap pose. Priority 60, `interrupt_policy: ignore`, `broker_publish: false`. Plays mirrored for a left-handed character. | Authored (YUI) | 6.2s |
| `tool_sit_pull` | oneshot | no | `tool_pull` while she sits on a window or in the armchair. Priority 60, `interrupt_policy: ignore`, `broker_publish: false`. Plays mirrored for a left-handed character. | Authored (YUI) | 1.17s |
| `tool_sit_tap` | reactive | yes | `tool_tap` while she sits on a window or in the armchair. Priority 60, `interrupt_policy: ignore`, `broker_publish: false`. Plays mirrored for a left-handed character. | Authored (YUI) | 3.6s |
| `tool_sit_push` | oneshot | no | `tool_push` while she sits on a window or in the armchair. Priority 60, `interrupt_policy: ignore`, `broker_publish: false`. Plays mirrored for a left-handed character. | Authored (YUI) | 1.4s |
| `tool_sit_puzzled` | reactive | yes | `tool_puzzled` while she sits on a window or in the armchair, with the same beats. Priority 60, `interrupt_policy: ignore`, `broker_publish: false`. Plays mirrored for a left-handed character. | Authored (YUI) | 7.2s |
| `tool_sit_solved` | oneshot | no | `tool_solved` while she sits on a window or in the armchair. Priority 60, `interrupt_policy: ignore`, `broker_publish: false`. Plays mirrored for a left-handed character. | Authored (YUI) | 6.2s |
| `entrance_peek` | oneshot | no | Launch Entrance part 1: both hands grip the bottom edge, she pulls up, sighs, winks, and slips back fully below `Y = 0`; head and neck pose carry gaze (no `lookAt` track). `grounded: false`, `root_lock_y: false`, `root_keep_xz: false`, `fade_ms: 0`, `broker_publish: false`. Carries VRM preset expression tracks (`blink`, `blinkRight`, `ee`, `happy`, `ih`, `oh`, `ou`, `relaxed`). | Authored (YUI) | 5.5s |
| `entrance_pop` | oneshot | no | Launch Entrance part 2: starts from the same hidden pose below `Y = 0` as `entrance_peek`'s end, hops vertically onto `Y = 0`, waves, and settles upright. `grounded: false`, `root_lock_y: false`, `root_keep_xz: false`, `fade_ms: 0`, `broker_publish: false`. Carries VRM preset expression tracks (`blink`, `ee`, `happy`, `oh`). | Authored (YUI) | 3.2s |
| `quit_take` | oneshot | no | She reaches for the Quit pill and hugs it to her chest, keeping its last frame until she puts it back or lets go. `grounded: true`, `root_keep_xz: true`, `broker_publish: false`. Plays mirrored when Quit sits on her screen right. | Authored (YUI) | 3.0s |
| `quit_return` | oneshot | no | She sets the held Quit pill back into the Character menu and settles upright. `grounded: true`, `root_keep_xz: true`, `broker_publish: false`. Plays mirrored when Quit sits on her screen right. | Authored (YUI) | 2.8s |
| `note_raise` | oneshot | no | Her right hand brings a small Notepad in from her right and both hands take it at her chest. Priority 60, `interrupt_policy: ignore`, `grounded: true`, `root_keep_xz: true`, `broker_publish: false`. | Authored (YUI) | 2.33s |
| `note_hold` | reactive | yes | Both hands hold the Notepad at her chest while she breathes. Priority 60, `interrupt_policy: ignore`, `grounded: true`, `root_keep_xz: true`, `broker_publish: false`. | Authored (YUI) | 3.6s |
| `note_lower` | oneshot | no | Her left arm drops, her right hand takes the Notepad out to her right, then lowers it. Priority 60, `interrupt_policy: ignore`, `grounded: true`, `root_keep_xz: true`, `broker_publish: false`. | Authored (YUI) | 2.83s |
| `chair_sit_down` | oneshot | no | She reaches back for both armrests and sits down. Priority 55, `grounded: true`, `root_keep_xz: true`, `broker_publish: false`. | Authored (YUI) | 3s |
| `chair_watch_in` | oneshot | no | From sitting down she leans back into the watching pose. Priority 55, `grounded: true`, `root_keep_xz: true`, `broker_publish: false`. | Authored (YUI) | 2s |
| `chair_watch` | state | yes | She leans on the backrest, facing the user, one hand on the armrest and one on her lap. Priority 55, `grounded: true`, `root_keep_xz: true`, `broker_publish: false`. | Authored (YUI) | 9s |
| `chair_doze_in_01` | oneshot | no | Her head sinks from the watching pose into the light doze. Priority 55, `grounded: true`, `root_keep_xz: true`, `broker_publish: false`. | Authored (YUI) | 3.5s |
| `chair_doze_01` | reactive | yes | The light doze: upright, head low, slow breathing. Priority 55, `grounded: true`, `root_keep_xz: true`, `broker_publish: false`. | Authored (YUI) | 5.5s |
| `chair_wake_01` | oneshot | no | She starts awake from the light doze and settles into the watching pose. Carries VRM 1.0 preset expression tracks (`blink`, `sad`, `surprised`, `oh`, `ou`). Priority 55, `grounded: true`, `root_keep_xz: true`, `broker_publish: false`. | Authored (YUI) | 5s |
| `chair_doze_in_02` | oneshot | no | She slides from the watching pose toward the armrest and stretches her legs out. Priority 55, `grounded: true`, `root_keep_xz: true`, `broker_publish: false`. | Authored (YUI) | 5s |
| `chair_doze_02` | reactive | yes | The deep doze: leaning to one side with her legs out, slow breathing. Priority 55, `grounded: true`, `root_keep_xz: true`, `broker_publish: false`. | Authored (YUI) | 8s |
| `chair_wake_02` | oneshot | no | She sits up from the deep doze into the watching pose. Carries VRM 1.0 preset expression tracks (`blink`, `sad`, `happy`, `oh`, `ou`). Priority 55, `grounded: true`, `root_keep_xz: true`, `broker_publish: false`. | Authored (YUI) | 3.73s |
| `chair_stand_up` | oneshot | no | She pushes up from both armrests, stands and stretches. Priority 55, `grounded: true`, `root_keep_xz: true`, `broker_publish: false`. | Authored (YUI) | 5.33s |
| `window_kick` | oneshot | no | She notices a crowding window on her screen left, steps back, delivers a high side kick (impact at f36), lands, folds her arms smugly, checks the user, and returns to stand. Priority 65, `interrupt_policy: replace`, `fade_ms: 200`, `grounded: true`, `root_keep_xz: true`, `broker_publish: false`. Plays mirrored for a screen-right window. | Authored (YUI) | 7.0s |
| `window_push_in` | oneshot | no | She drops into a lunge facing a crowding window on her screen left, coils, and plants both palms staggered onto its border (right palm f53, left palm f60) into the braced push seam. Priority 65, `interrupt_policy: replace`, `fade_ms: 200`, `grounded: true`, `root_keep_xz: true`, `broker_publish: false`. Plays mirrored for a screen-right window. | Authored (YUI) | 3.0s |
| `window_push_heave` | oneshot | no | Two-surge heavy straining push from the braced push seam (surges at f22 and f72) with head-down chin tuck, rear toe-pivot heel lift, and effort micro-tremor. Plays once. Priority 65, `interrupt_policy: replace`, `fade_ms: 80`, `grounded: true`, `root_keep_xz: true`, `broker_publish: false`. Plays mirrored for a screen-right window. | Authored (YUI) | 3.6s |
| `window_push_out` | oneshot | no | Final breakaway shove from the push seam (release at f19), forward-left stumble catch, upright recovery turn, contrapposto brow-wipe victory, and staggered return to stand. Priority 65, `interrupt_policy: replace`, `fade_ms: 80`, `grounded: true`, `root_keep_xz: true`, `broker_publish: false`. Plays mirrored for a screen-right window. | Authored (YUI) | 5.0s |

Touch reactions also read `tap.closeness_emotions`, `tap.region_marks`, `tap.closeness_marks`, and `tap.spam_mark` in `configs/avatar.json` (showing `angry` face and `anger` mark at `distant`, and `anger` on the fourth tap inside `spam_window_ms`).

### Walk

`walk` is the ambient floor or foreign-window-top stroll, played by the client's walk schedulers while the OS window translates along the supporting edge.

The clip has 39 keyframes at 30 FPS and is held for the length of an ambient stroll.

The VRM stays at scene origin while the OS window translates along the work-area bottom, and the root yaws ±90° toward the travel direction.

The window is paced at 1.34 m of stride per cycle, divided by the loaded clip's own duration, so the feet do not slide.

Priority 45 puts it above `idle`, and below `thinking` and the emote oneshots, which end the stroll by taking the clip. `kind: reactive` keeps it out of the return target a finishing oneshot resumes, so a stroll cut short never leaves the character walking on the spot. `broker_publish: false`.

#### Floor stroll

The floor stroll runs whenever the body is on `idle`, `thinking`, `thinking_free` or `walk`, through a turn's thinking, its filler and its response speech (expressions and lip-sync apply as they arrive). It ends in place when a response `motion_id` takes the body.

A floor stroll may continue past its own monitor's edge onto a neighbouring monitor that shares its floor line and scale factor, with the window translating frame by frame.

A stroll that starts over a stretch where the window would hang over a monitor beneath it with a different scale factor walks the same path. Instead of translating the window, it parks the OS window once over the whole path, moves the character inside the parked canvas, and parks the window once more where she lands.

An instant reply cancels it at once, and the perched stroll and the climb still yield to any turn in flight. The same clip covers the foreign-window-top stroll, whose crossings are described under [Jump](#jump), [Fall chain](#fall-chain) and [Seat transitions](#seat-transitions).

### Jump

`jump` is played by the client when the perched stroll crosses a height difference or a gap to an adjacent window's top, while the OS window travels the arc.

The VRM jumps in place at scene origin while the OS window travels a parabola between the two tops over the clip's airborne stretch (0.40 to 0.67 of its length). The window holds still before and after that stretch.

Priority 45 puts it above the `idle` baseline the walk hands the body back to before takeoff, and below the `drag` pickup that ends the jump. `broker_publish: false`.

A neighbour whose top is level with the host's within `perch_walk.level_tolerance_px` and overlaps or touches it is one ledge with the host, and the stroll's own leg walks across the seam onto it.

### Fall chain

`falling` and `landing` are the fall chain. The client plays them whenever the character is left in mid-air:

- a drag release that misses
- a perched sit that loses its host window
- a jump that loses its target
- the ambient step-off that walks a perched stroll off the outer edge of the ledge it is on

The window drops to the first landing surface below it: a foreign window top with standing room either side, or the work-area floor of the monitor under the feet.

One exception: a drag release whose feet hang below the floor line of a monitor above them by less than `fall.min_drop_frac` character heights lands on that line instead of falling down the monitor below.

`falling` holds for the whole descent, and `landing` plays the touchdown at its end. Both are `broker_publish: false`.

### Climb chain

`climb_up`, `climb_up_done`, `climb_down` and `climb_down_landing` are the climb chain, played by the client's climb scheduler while the OS window travels up or down a foreign window's side edge. The screen edges of a monitor that has another monitor directly above it are climb targets alongside window sides.

An ascent up such a monitor edge parks the OS window once over the whole climb, moves the character inside the parked canvas, and parks the window once more standing on the upper monitor's floor line rather than on a seat.

On the way up, the clip's rise per cycle comes out of the hips and goes into the window, so the VRM climbs in place at scene origin. The OS window rises along the chosen window edge and the root yaws ±90° toward the wall.

The window tracks the clip's own rise curve, counting each loop restart, so the hands do not slide.

A floor segment ending over a lower monitor has a descent edge at that monitor's screen edge. At stroll planning time, `descend.chance` chooses whether she walks there and descends.

`climb_down` also covers the step off the ledge. The clip crossfades in over a 400 ms slide down the wall, the one stretch where the window drives on its own clock.

On arrival, `descend.climb_down_chance` chooses between climbing down to `climb.descent_wall_offset_frac` character heights inside the edge and walking `fall.land_room_frac` character widths beyond it before falling. The whole descent uses one parked travel frame.

All four are `broker_publish: false`.

### Seat transitions

The client's sitter crossfades the body and eases the window on every seat entry and on the voluntary seat exits.

On every exit, the height the seat gave her body eases out over 500 ms, the default clip fade.

The renderer draws no frame while the pet window is hidden. A transition that starts then moves the window to its end at once. One that is running when the window hides stops where it is.

Seat entries are:

- a drag drop onto a window top
- a climb that reaches the ledge
- a perched stroll sitting back down
- a fall that lands on a window top

Voluntary exits are:

- a perched stroll standing up
- a climb descent leaving the seat

A drag pickup and a lost host window leave the seat at once, with no stand-up.

`window_sit` crossfades in over 500 ms while the window eases down by the measured standing-feet → seated-hips distance. The pin engages after.

A drag drop keeps the window where the user left it. A voluntary exit releases the pin, which crossfades her to `idle`, and the window eases up to the standing position over 500 ms.

### Thinking

`thinking` is a clip the client plays to cover the wait for a reply. It loops from the start of a backend turn until the response speech begins.

The clip plays forward↔reverse continuously (`pingpong: true`, single variant), seam-free at the turnaround, until interrupted. Its priority is 50, above `idle` and below the `window_sit` perch and the reactive emotes.

It is `broker_publish: false`, a purchased asset at `public/purchased_motions/thinking.vrma` that falls back to `thinking_free` (`idle_04`) when absent.

### Perch states

`window_sit` is a held window perch, engaged on every seat entry: a drag drop onto a window top, a climb that reaches the ledge, a perched stroll sitting back down, a fall that lands on a window top, and the avatar `sit_on_window` command.

It plays a sit variant, `pingpong: true` with `loop_cycles: [1, 3]` (forward↔reverse a random 1 to 3 round trips), crossfades to a different variant, and repeats until interrupted.

`peek` is the side-perch hold. Its hips stay pinned inside the app-window edge, so the clip's outward movement never leaves frame.

Both are client-held perch states with `broker_publish: false`.

## `idle` variants (ambient baseline pool)

While her voice speaks, from the first sentence whose audio starts until 2 s after it ends, the idle pool is only the entry's own `vrma_path`, `calm.vrma`; the pool for her closeness then plays again.

The neutral pool has 4 variants.

| variant file | source clip | ~len |
|---|---|---|
| calm.vrma | PET_POSE/PET_POSE_3 | 5.0s |
| idle_01.vrma | PET_MISC/HoverReaction | 2.5s |
| idle_04.vrma | UPDATE_2/PET_IDLE_UPDATE2_03 | 11.4s |
| idle_12.vrma | PET_IDLE/PET_IDLE_12 | 3.5s |

### Idle pools per closeness

`idle.closeness_variants` holds a pool for `closer` and one for `distant`; `neutral` uses `variants`. Each pool includes `calm.vrma`, the `vrma_path`. A key the entry lacks falls back to `variants`.

| closeness | pool |
|---|---|
| `closer` | `idle_14`, `idle_04`, `idle_13`, `idle_07`, `idle_01`, `idle_06`, `calm`, `idle_02`, `idle_03`, `idle_09`, `idle_10`, `idle_12`, `idle_05`, `hi_01`, `hi_02`, `stretch` |
| `distant` | `idle_14`, `calm`, `stretch`, `idle_01`, `idle_10` |

`idle_14.vrma` is the `Idle` clip of the 八ツ橋まろん pack (see Sources), 3.3s.

## `talk` variants (oneshot, random)

3 variants. Each talk clip is authored for YUI by layering gestures over the body of `idle_09` (`PET_IDLE/PET_IDLE_9`). `talk_01` and `talk_02` take their arm gestures from Bandai Namco Research Motiondataset-1; `talk_03` takes the arms of `idle_02` and `idle_08`. Each clip plays once to its end.

| variant file | source clip | ~len |
|---|---|---|
| talk_01.vrma | YUI over `idle_09`; Bandai Namco `guide_normal_001` | 5.5s |
| talk_02.vrma | YUI over `idle_09`; Bandai Namco `byebye_normal_001` and `guide_normal_001`, left arm of `idle_10` | 4.3s |
| talk_03.vrma | YUI over `idle_09`; arms of `idle_02` (`UPDATE_2/PET_IDLE_UPDATE2_01`) and `idle_08` (`PET_IDLE/PET_IDLE_8`) | 5.3s |

## `window_sit` variants (random)

7 variants. `window_sit` is a looping held state that ping-pongs each variant forward↔reverse a random 1 to 3 round trips (`loop_cycles: [1, 3]`), then crossfades to a different variant over `fade_ms: 700` with no settled-frame dwell (`cycle_dwell_ms: 0`).

On a seat entry the sitter starts `window_sit` with a 500 ms crossfade. A seat event that finds another motion current plays it at its own `fade_ms: 700`.

| variant file | source clip | ~len |
|---|---|---|
| sit_01.vrma | PET_SITTING/ME_02/PET_SIT_01 | 3.2s |
| sit_02.vrma | PET_SITTING/ME_02/PET_SIT_02 | 6.5s |
| sit_03.vrma | PET_SITTING/ME_02/PET_SIT_03 | 6.5s |
| sit_04.vrma | PET_SITTING/ME_02/PET_SIT_04 | 2.0s |
| sit_05.vrma | PET_SITTING/ME_02/PET_SIT_05 | 4.0s |
| suwari1.vrma | PET_SITTING/ME_02/suwari1 | 3.2s |
| suwari3.vrma | PET_SITTING/ME_02/suwari3 | 2.9s |

## `dance` variants (oneshot, random)

13 variants.

| variant file | source clip | ~len |
|---|---|---|
| dance_01.vrma | PET_DANCING/PET_DANCING | 14.2s |
| dance_02.vrma | PET_DANCING/PET_DANCING_2 | 1.3s |
| dance_03.vrma | PET_DANCING/PET_DANCING_3 | 3.9s |
| dance_04.vrma | PET_DANCING/PET_DANCING_4 | 2.3s |
| dance_05.vrma | PET_DANCING/PET_DANCING_5 | 1.7s |
| dance_06.vrma | PET_DANCING/PET_DANCING_6 | 2.4s |
| dance_07.vrma | PET_DANCING/PET_DANCING_7 | 5.0s |
| dance_08.vrma | PET_DANCING/PET_DANCING_8 | 2.4s |
| dance_09.vrma | PET_DANCING/PET_DANCING_9 | 4.5s |
| dance_10.vrma | PET_DANCING/PET_DANCING_10 | 21.8s |
| dance_11.vrma | PET_DANCING/PET_DANCING_11 | 27.4s |
| dance_12.vrma | PET_DANCING/PET_DANCING_12 | 6.3s |
| dance_13.vrma | PET_DANCING/PET_DANCING_13 | 19.6s |

## Sources

Clips either come from the six outside sources below or are authored for YUI. Durations are the source clip length.

### Mate Engine

[Mate Engine](https://github.com/shinyflvre/Mate-Engine) (Shiny) supplies the bulk set, extracted from the Unity project (`Assets/MATE ENGINE - Animations/…`) to `.vrma` via the `unity-cli exec → YuiExport.YuiVrmaExport.ExportBatch` pipeline (30 FPS, T-pose reference, model-independent retarget). Used under Mate Engine's non-commercial terms, with attribution to Shiny required; commercial use needs separate permission.

### necocoya

`Emote詰め合わせ(無料版)` / EmoteSet_Free_v130 by the circle `アンテナショップねここや` ([https://necocoya.booth.pm/](https://necocoya.booth.pm/)) supplies seventeen Unity Humanoid clips, converted to `.vrma` through the same `YuiExport.YuiVrmaExport` route as the shipped `suneru.vrma`.

| motion id | source clip |
|---|---|
| `sulk` | `06_suneru` (拗ね = sulk/pout) |
| `hi_01` | `01_tefuri1` |
| `hi_02` | `01_tefuri3` |
| `bow` | `02_ojigi` |
| `excited` | `03_ukiuki` |
| `banzai` | `04_banzai` |
| `peace` | `05_peace1`, `06_peace2` |
| `flustered` | `04_hawawa` |
| `startled` | `05_obie` |
| `stretch` | `07_akubi` |
| `gaow` | `07_gaow` |
| `peek_in` | `08_hyokkori` |
| `orz` | `10_orz` |
| `shy` | `13_tere1`, `14_tere2` |
| `sleep` | `17_sleep` |

Distribution names the product, the circle and the Booth link, as the source manual requires. Modification and conversion are permitted, and so is redistribution bundled with that credit; standalone resale of the raw file is prohibited.

### 八ツ橋まろん

[八ツ橋まろん「サンプルモーションパック」](https://booth.pm/ja/items/1570252) supplies `idle_14.vrma`, the pack's `Idle` clip (3.267 s). Its Unity `.anim` is converted to `.vrma` with the Mate-Engine exporter at 30 FPS. The item page grants the licence: 「このアニメーションは、私的利用・商用利用など、ご自由にお使いください。再配布も可です。」 No credit is required, and the catalog records the source.

### Bandai Namco Research

[Bandai-Namco-Research-Motiondataset-1](https://github.com/BandaiNamcoResearchInc/Bandai-Namco-Research-Motiondataset) by Bandai Namco Research Inc. supplies `guide_normal.vrma`, its `guide` content in the `normal` style (`dataset-1_guide_normal_001`), under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). The BVH is converted to `.vrma`, then trimmed to its first 1.40 s so the clip ends on the point; the full clip lowers the hand again by 2.83 s.

The clip's hips and legs are held at the first frame, so she stands on both feet while she points. Its spine and chest turn 35° toward the point side as the arm rises, the neck turning back part of it so she faces the user.

The same dataset supplies `talk_01` and `talk_02` as modified clips, under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/): each talk clip layers gestures over the body of `idle_09`; `talk_01` uses `guide_normal_001`, and `talk_02` uses `byebye_normal_001` and `guide_normal_001` with the left arm of `idle_10`.

### もいらんど

[もいらんど: thinking](https://booth.pm/ja/items/5562384) supplies `thinking` only. It is a purchased licensed asset. It is kept at `public/purchased_motions/thinking.vrma`, gitignored and never committed to a public repository (see [`public/purchased_motions/AGENTS.md`](https://github.com/yw0nam/YUI/blob/main/public/purchased_motions/AGENTS.md)). When the file is absent locally, `thinking` plays `thinking_free`, which reuses `idle_04.vrma`.

### Mixamo

[Mixamo](https://www.mixamo.com/) supplies eight clips, royalty-free under the Mixamo terms.

They are converted to `.vrma` through the Mate-Engine `YuiExport.YuiVrmaExport` pipeline (30 FPS) with a skinned (bind-pose) source avatar. `jump`, the fall pair and the climb set are exported from the "Maria WProp J J Ong" character.

| id | Mixamo clip |
|---|---|
| `walk` | "Walking", in-place |
| `jump` | "Jump", in-place |
| `falling` | "Falling_2" |
| `landing` | "Falling_and_landing" |
| `climb_up` | "Climbing Up Wall" |
| `climb_up_done` | "Climbing To Top" |
| `climb_down` | "Climbing Down Wall" |
| `climb_down_landing` | "Climbing Down_landing" |

## Agent vocabulary

`broker_publish` defaults to `true`.

A `false` entry stays renderable locally but is kept out of the agent-facing motion vocabulary on every transport, as are all `reactive` and `ambient` entries: the declared tool's `motion_id` enum and the WebSocket `vocabulary` frames. The agent therefore never selects it.

The agent-selectable set is `happy, laugh, embarrassed, sheepish, dance, sulk, startled, flustered, shy`, plus every custom motion. Each character can switch any of them out under **Settings › Character › Advanced › Motions by situation › In conversation**; the vocabulary is re-sent when a switch, a custom motion's name or the list changes.

| motion | why it is out of the vocabulary |
|---|---|
| `idle` | ambient baseline, auto-played |
| `drag` | `kind: reactive` pickup |
| `head_pat`, `head_pat_closer`, `head_pat_distant` | `kind: reactive` pat loops |
| `body_tap`, `body_tap_closer`, `body_tap_distant` | `broker_publish: false`, the chest and hips tap clips; `embarrassed` stays agent-selectable |
| `peek`, `window_sit` | `broker_publish: false`, client-held perch states |
| `thinking`, `thinking_free` | `broker_publish: false`, client-played while waiting for a reply |
| `talk` | `broker_publish: false`, the client's co-speech gesture over `calm` |
| `calm` | `broker_publish: false`, the Settings visit's entry clip |
| `walk` | `kind: reactive` + `broker_publish: false`, the client-scheduled ambient stroll |
| `jump` | `broker_publish: false`, its window-to-window crossing |
| `falling`, `landing` | `broker_publish: false`, the client-owned fall chain |
| `climb_up`, `climb_up_done`, `climb_down`, `climb_down_landing` | `broker_publish: false`, the client-owned climb chain |
| `guide` | `broker_publish: false`, the client's point toward her Ask window |
| `quit_take`, `quit_return` | `broker_publish: false`, client-played Quit take and put-back clips |
| `note_raise`, `note_hold`, `note_lower` | `broker_publish: false`, client-played Notepad clips |
| `chair_sit_down`, `chair_watch_in`, `chair_watch`, `chair_doze_in_01`, `chair_doze_01`, `chair_wake_01`, `chair_doze_in_02`, `chair_doze_02`, `chair_wake_02`, `chair_stand_up` | `broker_publish: false`, client-played armchair clips |
| `window_kick`, `window_push_in`, `window_push_heave`, `window_push_out` | `broker_publish: false`, client-played window push clips |
| `tool_pull`, `tool_tap`, `tool_push`, `tool_puzzled`, `tool_solved`, `tool_sit_pull`, `tool_sit_tap`, `tool_sit_push`, `tool_sit_puzzled`, `tool_sit_solved` | `broker_publish: false`, client-played tool-panel chain |
| `entrance_peek`, `entrance_pop` | `broker_publish: false`, client-played launch Entrance clips |
| `hi_01`, `hi_02`, `idle_10`, `bow`, `excited`, `stretch`, `gaow`, `peek_in` | `broker_publish: false`, client-played stage reactions and entry sets |
| `banzai`, `peace`, `orz`, `sleep` | `broker_publish: false`, played only with **Play** on **Character** |

## Playback settings

### Motions on Character

**Settings › Character › Advanced › Motions by situation** sets every motion choice for the character the settings window edits. Each character keeps its own choices in `yui.motion_settings`; a new character made from another copies them. `configs/motions.json` is never written.

- **A place with one clip** (a head pat at one closeness, a pickup, a settings visit clip) plays its default clip or a custom motion the user picks with Change. The custom clip keeps the place's playback policy: its loop, priority, grounding and root locks.
- **A place whose clips rotate** (`idle` per closeness, and every entry with `variants`) lists its built-in clips and the custom motions added to it, each with an on/off switch. The rotation picks only from the switched-on clips. With every clip off, the place plays the entry's own `vrma_path`. An idle clip switched off while it plays gives way at once.
- **A motion the agent may pick** carries a switch that keeps it in or out of the [agent vocabulary](#agent-vocabulary). It is a vocabulary filter, not a render gate: a cue naming a switched-off motion still plays.

Play beside any clip makes her play it once on the Settings stage and then return to what she was doing. Play is disabled while she has stepped aside or her window is closed.

### Closeness

The closeness (`closer`, `neutral` or `distant` in the config) is the one the character's relation toward the user gives, and neutral while the Relations switch is off.

A head pat and a chest or hips tap play the clip `tap.closeness_motions` names for it, and idle draws from its pool. A closeness change applies at the next pat or tap. An idle clip outside the new pool, or one that loops alone, gives way at once; any other plays on to the next rotation.

### Vertical root lock

`root_lock_y` defaults to `false`. The loader strips a clip's baked horizontal root drift from every entry, but leaves vertical motion alone because that is the bob. A `true` entry has its hips-Y track levelled instead. Every key moves onto the hips height the VRM has in its rest pose. The curve that comes out is kept beside the clip.

It is set on the four climb clips, whose rise and fall is the movement. The OS window replays that curve. As a result:

- the clip and the window compose to the authored motion exactly once;
- a loop has no seam left to snap at;
- a clip captured with the hips a metre above standing does not play a metre up the canvas.

The flag rides in the clip-cache key, so two entries sharing one `.vrma` can disagree on it.

### Horizontal root motion kept

`root_keep_xz` defaults to `false`. The loader leaves the clip's hips X/Z where the clip authored them, for a clip whose horizontal travel is part of its authored motion. It rides in the clip-cache key like `root_lock_y`, and is combinable with `root_lock_y`.

### Grounding

`grounded` defaults to `false`. While a `true` entry plays, the renderer moves the whole model up or down so its lowest sole sits on the floor: it lifts a sole that sinks and lowers one that floats.

A sole is a skinned vertex whose strongest skin weight is on `leftFoot`, `rightFoot`, `leftToes` or `rightToes`, or on a non-humanoid bone under one of them. A skirt or a spring chain hung from a leg is never a sole. The renderer reads the sole points from each VRM once, at load, in its rest pose.

No smoothing filter runs while a grounded motion plays. When the playing motion changes between grounded and not grounded, the applied share of the offset follows the mixer's crossfade over the incoming motion's `fade_ms`. A motion that is not grounded keeps the scene height the perch gives it.

The grounded entries are `idle`, `talk`, `head_pat`, `head_pat_closer`, `head_pat_distant`, `body_tap`, `body_tap_closer`, `body_tap_distant`, `happy`, `laugh`, `embarrassed`, `guide`, `sheepish`, `calm`, `thinking`, `thinking_free`, `walk`, `sulk`, `hi_01`, `hi_02`, `idle_10`, `bow`, `excited`, `banzai`, `peace`, `flustered`, `startled`, `stretch`, `gaow`, `peek_in`, `orz`, `shy`, `sleep`, `dance`, `tool_pull`, `tool_tap`, `tool_push`, `tool_puzzled`, `tool_solved`, `quit_take`, `quit_return`, `note_raise`, `note_hold` and `note_lower`.

Also grounded: `chair_sit_down`, `chair_watch_in`, `chair_watch`, `chair_doze_in_01`, `chair_doze_01`, `chair_wake_01`, `chair_doze_in_02`, `chair_doze_02`, `chair_wake_02`, `chair_stand_up`, `window_kick`, `window_push_in`, `window_push_heave` and `window_push_out`.

The clips sink without it because `createVRMAnimationClip` scales only the hips translation to the model and copies the leg rotations as authored. A model whose leg length or sole height differs from the clip's source rig sinks or floats.

### Missing-clip fallback

A motion whose clip fails to load (missing or invalid `.vrma` for the live VRM) plays its default clip first when a custom motion had replaced it, then its entry's `fallback` once when one is set and registered. If the fallback fails too, or none is set, the motion recovers to `idle`.

A clip in a rotation that failed once is skipped by every later pick, so the rotation keeps playing its other clips.

A fallback never chains to its own fallback, so `A → B → A` cannot happen. The renderer force-commits what it plays, so the failed id never pins controller state or blocks a later idle by priority. `fallback` names another registered motion id and may not name the entry's own id.

## Custom motions

A user adds `.vrma` clips ([VRM Animation](https://vrm.dev/en/vrma/)) from **Settings › Character › Advanced › Motion files › Add from file…**, several at once. Each file is copied into the app data folder's `motions/`. A refused file is named with its reason, and the other files are still added.

A file is accepted when it is a self-contained VRM Animation: glTF binary version 2 with the `VRMC_vrm_animation` extension, at least one animation, no external files, and at most 64 MiB.

### Name and playback

A custom motion is a new motion id that plays once (`kind: oneshot`, `loop: false`, `priority: 70`, `interrupt_policy: replace`). Its name is its id. The name starts as the file name, gets `_2` or `_3` when another motion already has that id, and can be renamed.

The agent sees only that name, so name a clip for what it shows (`greeting`, `peace_sign`). A custom motion joins the agent vocabulary at once. The user can also use it in place of a built-in clip or add it to a rotation.

### Shared list, per-character use

The list of custom motions is shared by every character (`yui.user_motions`). Where each character uses them is that character's own choice. Custom motions stay out of `.yui` character files, because clip licences usually forbid redistribution.

Deleting a custom motion deletes its file. A custom motion whose file is gone from `motions/` shows **File missing**, with Play disabled. In both cases a place with one clip plays its default clip again and a rotation skips the clip. A deleted motion leaves the agent vocabulary; a cue naming a motion whose file is gone recovers to `idle`.

From a source checkout, a clip can ship as a built-in motion: see [Add a motion](add-a-motion.md).
