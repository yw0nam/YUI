# Motion catalog

This page lists every motion id in [`configs/motions.json`](https://github.com/yw0nam/YUI/blob/main/configs/motions.json): what it looks like, its playback policy, and the source clip it comes from. Keep it in sync with the registry.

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

Each family has a sub-section under [Top-level motions](#top-level-motions); sources and the client-side switches sit below the catalog.

## Naming convention

A motion id is named for the emotion or state it expresses, with a few patterns:

| pattern | usage |
|---|---|
| default, `{emotion}` | the bare emotion or state: `happy`, `laugh`, `embarrassed`, `sheepish`, `calm` |
| indexed, `{emotion}_NN` | when several clips express the same id, suffix a zero-padded number (`idle_01`, `dance_13`, `sit_01`) |
| descriptive exception | motions whose action or pose is itself the clearest identifier keep that descriptive name instead of an emotion label: `idle`, `drag`, `head_pat`, `peek`, `window_sit`, `thinking`, `walk`, `jump`, `climb_up`, `climb_down`, `dance` |

## Top-level motions

`idle`, `idle_lively`, `window_sit`, `dance`, `peace` and `shy` are single registry entries with a `variants[]` list and `variant_policy: "random"`, so each trigger plays a random variant (immediate repeat avoided). The character-facing id is the pool id; individual variant files are not separate registry entries.

| id | kind | loop | description | source clip | ~len |
|---|---|---|---|---|---|
| `idle` | ambient | yes (cycle) | Calm ambient baseline: a random pool of `calm.vrma` and the three calmest idle variants (see below). `pingpong: true` with `loop_cycles: [1, 3]`: each variant plays forward↔reverse a random 1 to 3 round trips, then rotates to a fresh variant. | PET_POSE / PET_IDLE / PET_MISC | — |
| `idle_lively` | oneshot | no | Agent-selectable random lively-fidget pool (see below). Plays one variant once, then returns to the prior stable motion. | PET_IDLE / UPDATE_2 | — |
| `drag` | reactive | yes | Pickup reaction while the window is being dragged. | PET_MISC/PET_DRAGGING | — |
| `head_pat` | reactive | yes | Head-pat reaction, held for as long as the press stays on the head region. `pingpong: true` (single variant): plays forward↔reverse continuously until the release clears it. `broker_publish: false`. Reuses `idle_10.vrma` as the pat loop. | PET_IDLE/PET_IDLE_10 | 11.0s |
| `falling` | reactive | yes | Falling loop, held for the whole descent to the surface below. `broker_publish: false`. | Mixamo "Falling_2" | 2.78s |
| `landing` | oneshot | no | Touchdown at the end of a fall, then recover to standing. A fall that came down on a window top takes its seat once this clip hands the body back. `broker_publish: false`. | Mixamo "Falling_and_landing" | 7.18s |
| `climb_up` | reactive | yes | Wall-climb loop held for the length of an ascent. `root_lock_y: true`, so the window carries the rise (see [Climb chain](#climb-chain)). `broker_publish: false`. | Mixamo "Climbing Up Wall" | 1.98s |
| `climb_up_done` | oneshot | no | Pull-over onto the ledge that ends an ascent. `root_lock_y: true`: the window follows the clip's own rise, leaving the feet on the window's top edge. `broker_publish: false`. | Mixamo "Climbing To Top" | 4.0s |
| `climb_down` | reactive | yes | Wall-descent loop held for the length of a descent. `root_lock_y: true`: the window follows the clip's own ~1.05 m per cycle. `broker_publish: false`. | Mixamo "Climbing Down Wall" | 2.0s |
| `climb_down_landing` | oneshot | no | Touchdown at the end of a descent. `root_lock_y: true`: the window follows the clip's own ~0.24 m drop onto the work-area floor. `broker_publish: false`. | Mixamo "Climbing Down_landing" | 1.38s |
| `happy` | oneshot | no | Happy reaction. | PET_MISC/PET_HAPPY | — |
| `laugh` | oneshot | no | Laughing reaction. | PET_MISC/PET_LAUGHING | — |
| `embarrassed` | oneshot | no | Strongly embarrassed; shy finger-point gesture. | PET_MISC/PET_SHY_POINT | — |
| `sheepish` | oneshot | no | Sheepish/awkward standing gesture; one hand raised to the head/hair. | PET_POSE/PET_POSE_2 | 6.8s |
| `calm` | oneshot | no | Calm standing gesture; hands folded together in front. | PET_POSE/PET_POSE_3 | 5.0s |
| `peek` | state | yes (cycle) | Held while side-perched. The clip mirrors on its configured side. `crossfade_loop: true`: the clip clamps on its last frame and crossfades back to frame 0 (`fade_ms: 700`) each loop, hiding the wrap seam. `broker_publish: false`. | PET_HIDING/PET_HIDE | 14.0s |
| `thinking` | state | yes | Looping thinking pose, played by the client as a TTFT latency affordance (see [Thinking](#thinking)). `pingpong: true` (single variant), priority 50. `broker_publish: false`. Purchased asset at `public/purchased_motions/thinking.vrma`; falls back to `thinking_free` (`idle_04`) when absent. | もいらんど thinking | — |
| `thinking_free` | state | yes | Free stand-in for `thinking` when the purchased clip is absent: the `idle_04` pose under the same policy. `pingpong: true` (single variant), priority 50. `broker_publish: false`. | UPDATE_2/PET_IDLE_UPDATE2_03 | 11.4s |
| `sulk` | oneshot | no | Sulk/pout (拗ね) emotion gesture. | necocoya EmoteSet_Free_v130 / `06_suneru` | 4.2s |
| `hi_01` | oneshot | no | One hand raised and waved side to side. | necocoya EmoteSet_Free_v130 / `01_tefuri1` | 5.5s |
| `hi_02` | oneshot | no | One hand raised and waved side to side, the second take. | necocoya EmoteSet_Free_v130 / `01_tefuri3` | 5.8s |
| `idle_10` | oneshot | no | The `idle_10.vrma` side turn played once, a Settings stage entry clip. `broker_publish: false`. | PET_IDLE/PET_IDLE_10 | 11.0s |
| `bow` | oneshot | no | Polite standing bow. | necocoya EmoteSet_Free_v130 / `02_ojigi` | 7.5s |
| `excited` | oneshot | no | Buoyant, cheerful bounce on the spot. | necocoya EmoteSet_Free_v130 / `03_ukiuki` | 6.0s |
| `banzai` | oneshot | no | Banzai cheer with both arms thrown up. | necocoya EmoteSet_Free_v130 / `04_banzai` | 7.0s |
| `peace` | oneshot | no | Random peace-sign pool: a V-sign held to the camera. | necocoya EmoteSet_Free_v130 / `05_peace1`, `06_peace2` | 6.8s / 6.5s |
| `flustered` | oneshot | no | Flustered panic, hands waving. | necocoya EmoteSet_Free_v130 / `04_hawawa` | 8.3s |
| `startled` | oneshot | no | Frightened cower. | necocoya EmoteSet_Free_v130 / `05_obie` | 3.5s |
| `stretch` | oneshot | no | Long stretch with a stretch. | necocoya EmoteSet_Free_v130 / `07_akubi` | 9.6s |
| `gaow` | oneshot | no | Playful roar with clawed hands. | necocoya EmoteSet_Free_v130 / `07_gaow` | 5.0s |
| `peek_in` | oneshot | no | Pops up from the side as if peeking in. | necocoya EmoteSet_Free_v130 / `08_hyokkori` | 14.0s |
| `orz` | oneshot | no | Despair pose: head down, collapsed forward. | necocoya EmoteSet_Free_v130 / `10_orz` | 5.3s |
| `shy` | oneshot | no | Random shy pool: bashful fidget, face turned away. | necocoya EmoteSet_Free_v130 / `13_tere1`, `14_tere2` | 6.5s / 6.5s |
| `sleep` | oneshot | no | Sleepy sway settling into sleep. | necocoya EmoteSet_Free_v130 / `17_sleep` | 10.0s |
| `walk` | reactive | yes | In-place walk cycle (39 keyframes at 30 FPS), played by the client during an ambient stroll (see [Walk](#walk)). Priority 45. `broker_publish: false`. | Mixamo Walking | 1.27s |
| `jump` | oneshot | no | Standing jump, played once when a perched stroll crosses a height difference or a gap to an adjacent window's top (see [Jump](#jump)). Priority 45. `broker_publish: false`. | Mixamo "Jump" | 1.6s |
| `window_sit` | state | yes | Held window-perch (see [Perch states](#perch-states)). `broker_publish: false`. Engaged on every seat entry. | PET_SITTING/* | — |
| `dance` | oneshot | no | Random dance pool (see below). | PET_DANCING/* | — |

> `sheepish` and `calm` are standing gestures, not sitting.

### Walk

`walk` is the ambient floor or foreign-window-top stroll, played by the client's walk schedulers while the OS window translates along the supporting edge.

The clip is an in-place walk cycle of 39 keyframes at 30 FPS, held for the length of an ambient stroll.

The VRM stays at scene origin while the OS window translates along the work-area bottom, and the root yaws ±90° toward the travel direction.

The window is paced at 1.34 m of stride per cycle, divided by the loaded clip's own duration, so the feet do not slide.

Priority 45 puts it above `idle`, and below `thinking` and the emote oneshots, which end the stroll by taking the clip. `kind: reactive` keeps it out of the return target a finishing oneshot resumes, so a stroll cut short never leaves the character walking on the spot. `broker_publish: false`.

#### Floor stroll

The floor stroll runs whenever the body is on `idle`, `thinking`, `thinking_free` or `walk`, through a turn's thinking, its filler and its response speech (expressions and lip-sync apply as they arrive). It ends in place when a response `motion_id` takes the body.

A floor stroll may continue past its own monitor's edge onto a neighbouring monitor that shares its floor line and scale factor, with the window translating frame by frame.

A stroll that starts over a stretch where the window would hang over a monitor beneath it with a different scale factor walks the same path. Instead of translating the window, it parks the OS window once over the whole path, moves the character inside the parked canvas, and parks the window once more where she lands.

A reflex turn cancels it at once, and the perched stroll and the climb still yield to any turn in flight. The same clip covers the foreign-window-top stroll, whose crossings are described under [Jump](#jump), [Fall chain](#fall-chain) and [Seat transitions](#seat-transitions).

### Jump

`jump` is played by the client when the perched stroll crosses a height difference or a gap to an adjacent window's top, while the OS window travels the arc.

The VRM jumps in place at scene origin while the OS window travels a parabola between the two tops over the clip's airborne stretch (0.40 to 0.67 of its length). The crouch and the recovery play with the window held still.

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

`thinking` is a client-played TTFT latency affordance. It loops from the start of a backend turn until the response speech begins.

The pose plays forward↔reverse continuously (`pingpong: true`, single variant), seam-free at the turnaround, until interrupted. Its priority is 50, above `idle` and below the `window_sit` perch and the reactive emotes.

It is `broker_publish: false`, a purchased asset at `public/purchased_motions/thinking.vrma` that falls back to `thinking_free` (`idle_04`) when absent.

### Perch states

`window_sit` is a held window perch, engaged on every seat entry: a drag drop onto a window top, a climb that reaches the ledge, a perched stroll sitting back down, a fall that lands on a window top, and the avatar `sit_on_window` command.

It plays a sit variant, `pingpong: true` with `loop_cycles: [1, 3]` (forward↔reverse a random 1 to 3 round trips), crossfades to a different variant, and repeats until interrupted.

`peek` is the side-perch hold. Its hips stay pinned inside the app-window edge, so the clip's walk-away never leaves frame.

Both are client-held perch states with `broker_publish: false`.

## `idle` variants (ambient baseline pool)

4 variants.

| variant file | description | source clip | ~len |
|---|---|---|---|
| calm.vrma | Calm standing gesture; hands folded together in front. | PET_POSE/PET_POSE_3 | 5.0s |
| idle_01.vrma | Standing, hands framed together at the chest, slight turn, playful. | PET_MISC/HoverReaction | 2.5s |
| idle_04.vrma | Standing, 3/4 turn, one hand raised to touch her hair, coy. | UPDATE_2/PET_IDLE_UPDATE2_03 | 11.4s |
| idle_12.vrma | Standing, weight shifted onto one hip, subtle head tilt and knowing smile, sultry calm. | PET_IDLE/PET_IDLE_12 | 3.5s |

## `idle_lively` variants (oneshot, random)

10 variants.

| variant file | description | source clip | ~len |
|---|---|---|---|
| idle_02.vrma | Standing, arm lifts to the chin then crosses at the chest, cape swirling, energetic. | UPDATE_2/PET_IDLE_UPDATE2_01 | 16.5s |
| idle_03.vrma | Standing, one arm raised high in an open-palm wave, cheerful greeting. | UPDATE_2/PET_IDLE_UPDATE2_02 | 13.2s |
| idle_05.vrma | Standing, both arms thrown overhead in a big stretch, cape flaring wide, energetic. | UPDATE_2/PET_IDLE_UPDATE2_04 | 12.0s |
| idle_06.vrma | Standing, quick half-turn with a leg cross and hip dip, hair swinging out, playful twirl. | PET_IDLE/PET_IDLE_6 | 5.7s |
| idle_07.vrma | Standing, glancing back over the shoulder with one hand raised in a small wave, hair swept aside, flirty. | PET_IDLE/PET_IDLE_7 | 9.3s |
| idle_08.vrma | Standing, arms sweep open wide then settle back at sides, sleeves fluttering, breezy sway. | PET_IDLE/PET_IDLE_8 | 6.0s |
| idle_09.vrma | Hands on hips, confident smirk, quick turn sends hair whipping to the side, playful, sassy. | PET_IDLE/PET_IDLE_9 | 10.0s |
| idle_10.vrma | Side turn, hair caught in a windswept flick, hands settle clasped behind the back, coy, flirty. | PET_IDLE/PET_IDLE_10 | 11.0s |
| idle_11.vrma | Standing, hands raised to shoulder height with fingers curled like claws, playful jab, feisty. | PET_IDLE/PET_IDLE_11 | 4.1s |
| idle_13.vrma | Standing, glances back over the shoulder then leans in with hip cocked, flirty tease. | PET_IDLE/PET_IDLE_13 | 4.1s |

## `window_sit` variants (random)

7 variants: a mix of floor sits and edge/perch sits. All lower the hips when seated. `window_sit` is a looping held state that ping-pongs each variant forward↔reverse a random 1 to 3 round trips (`loop_cycles: [1, 3]`), then crossfades to a different variant over `fade_ms: 700` with no settled-frame dwell (`cycle_dwell_ms: 0`).

On a seat entry the sitter starts `window_sit` with a 500 ms crossfade. A seat event that finds another motion current plays it at its own `fade_ms: 700`.

| variant file | description | source clip | ~len |
|---|---|---|---|
| sit_01.vrma | Floor sit, legs folded to one side, one hand supporting, elegant. | PET_SITTING/ME_02/PET_SIT_01 | 3.2s |
| sit_02.vrma | Sits upright on an edge, knees together, best for window-perch. | PET_SITTING/ME_02/PET_SIT_02 | 6.5s |
| sit_03.vrma | Sideways floor sit, hand to chin, cute. | PET_SITTING/ME_02/PET_SIT_03 | 6.5s |
| sit_04.vrma | Edge sit, knees together, hands resting on lap, demure. | PET_SITTING/ME_02/PET_SIT_04 | 2.0s |
| sit_05.vrma | Cross-legged floor sit, one hand to the head, relaxed/casual. | PET_SITTING/ME_02/PET_SIT_05 | 4.0s |
| suwari1.vrma | Compact floor sit, knees drawn up. | PET_SITTING/ME_02/suwari1 | 3.2s |
| suwari3.vrma | Floor sit leaning back, one hand propped behind, relaxed. | PET_SITTING/ME_02/suwari3 | 2.9s |

## `dance` variants (oneshot, random)

13 variants, ranging from short gestures (~1.3s) to full routines (~27s).

| variant file | description | source clip | ~len |
|---|---|---|---|
| dance_01.vrma | Energetic: both arms spread, scarf flowing. | PET_DANCING/PET_DANCING | 14.2s |
| dance_02.vrma | Short: hands at the waist. | PET_DANCING/PET_DANCING_2 | 1.3s |
| dance_03.vrma | One hand reaching out to the side, legs apart. | PET_DANCING/PET_DANCING_3 | 3.9s |
| dance_04.vrma | Idol-style: hands in fists near the chest. | PET_DANCING/PET_DANCING_4 | 2.3s |
| dance_05.vrma | Subtle hand gesture. | PET_DANCING/PET_DANCING_5 | 1.7s |
| dance_06.vrma | Weight-shift step, one arm crossed to chest. | PET_DANCING/PET_DANCING_6 | 2.4s |
| dance_07.vrma | Medium routine (calmer). | PET_DANCING/PET_DANCING_7 | 5.0s |
| dance_08.vrma | One arm extended, scarf flaring dramatically. | PET_DANCING/PET_DANCING_8 | 2.4s |
| dance_09.vrma | Raised hand / wave-like move. | PET_DANCING/PET_DANCING_9 | 4.5s |
| dance_10.vrma | Long full routine, expressive. | PET_DANCING/PET_DANCING_10 | 21.8s |
| dance_11.vrma | Longest: full routine with spins. | PET_DANCING/PET_DANCING_11 | 27.4s |
| dance_12.vrma | Gentle, cute. | PET_DANCING/PET_DANCING_12 | 6.3s |
| dance_13.vrma | Celebratory: both arms raised in a V. | PET_DANCING/PET_DANCING_13 | 19.6s |

## Sources

Clips come from four origins. Durations are the source clip length.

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

### もいらんど

[もいらんど: thinking](https://booth.pm/ja/items/5562384) supplies `thinking` only. It is a purchased licensed asset. It is kept at `public/purchased_motions/thinking.vrma`, gitignored and never committed to a public repository (see [`public/purchased_motions/AGENTS.md`](https://github.com/yw0nam/YUI/blob/main/public/purchased_motions/AGENTS.md)). When the file is absent locally, `thinking` plays `thinking_free`, which reuses `idle_04.vrma`.

### Mixamo

[Mixamo](https://www.mixamo.com/) supplies eight clips, royalty-free under the Mixamo terms.

They are converted to `.vrma` through the Mate-Engine `YuiExport.YuiVrmaExport` pipeline (30 FPS) with a with-skin (bind-pose) source avatar. `jump`, the fall pair and the climb set are exported from the "Maria WProp J J Ong" character.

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

A `false` entry stays renderable locally but is kept out of the agent-facing motion vocabulary on every transport, as are all `reactive` and `ambient` entries: the declared tool's `motion_id` enum and the push `vocabulary` frames. The agent therefore never selects it.

The agent-selectable set is `happy, laugh, embarrassed, sheepish, calm, idle_lively, dance, sulk`.

| motion | why it is out of the vocabulary |
|---|---|
| `idle` | ambient baseline, auto-played |
| `drag` | `kind: reactive` pickup |
| `head_pat` | `kind: reactive` pat loop |
| `peek`, `window_sit` | `broker_publish: false`, client-held perch states |
| `thinking`, `thinking_free` | `broker_publish: false`, client-played TTFT affordance |
| `walk` | `kind: reactive` + `broker_publish: false`, the client-scheduled ambient stroll |
| `jump` | `broker_publish: false`, its window-to-window crossing |
| `falling`, `landing` | `broker_publish: false`, the client-owned fall chain |
| `climb_up`, `climb_up_done`, `climb_down`, `climb_down_landing` | `broker_publish: false`, the client-owned climb chain |
| `hi_01`, `hi_02`, `idle_10`, `bow`, `excited`, `banzai`, `peace`, `flustered`, `startled`, `stretch`, `gaow`, `peek_in`, `orz`, `shy`, `sleep` | `broker_publish: false`, client-played stage reactions and entry families |

## Playback settings

### Idle selection

Each `idle` variant carries an on/off switch on the Motion and desktop page. The selection is a localStorage overlay (`yui.idle_motions`, the disabled set keyed by variant file path), and `configs/motions.json` is never written.

The ambient cycle picks only from the enabled variants and re-reads the selection on every rotation, so a change lands after the playing variant finishes its cycle. The pool's `vrma_path` (`calm.vrma`) is the fallback baseline and cannot be disabled.

### Expression selection

Each agent-selectable motion carries an on/off switch on the Motion and desktop page, grouped by category. The selection is a localStorage overlay (`yui.express_motions`, the disabled set keyed by motion id), and `configs/motions.json` is never written.

It narrows the vocabulary carried in push frames and in the `motion_id` enum of the declared `generate_express` tool schema, on both request transports. Turning every motion off drops `motion_id` from that schema. It is a vocabulary filter, not a render gate: a cue naming a deselected motion still plays.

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

The grounded entries are `idle`, `idle_lively`, `head_pat`, `happy`, `laugh`, `embarrassed`, `sheepish`, `calm`, `thinking`, `thinking_free`, `walk`, `sulk`, `hi_01`, `hi_02`, `idle_10`, `bow`, `excited`, `banzai`, `peace`, `flustered`, `startled`, `stretch`, `gaow`, `peek_in`, `orz`, `shy`, `sleep` and `dance`.

The clips sink without it because `createVRMAnimationClip` scales only the hips translation to the model and copies the leg rotations as authored. A model whose leg length or sole height differs from the clip's source rig sinks or floats.

### Missing-clip fallback

A motion whose clip fails to load (missing or invalid `.vrma` for the live VRM) plays its entry's `fallback` once when one is set and registered. If the fallback fails too, or none is set, the motion recovers to `idle`.

A fallback never chains to its own fallback, so `A → B → A` cannot happen. The renderer force-commits what it plays, so the failed id never pins controller state or blocks a later idle by priority. `fallback` names another registered motion id and may not name the entry's own id.

