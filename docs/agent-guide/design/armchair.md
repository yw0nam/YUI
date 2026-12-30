# Armchair

While a Focus runs, an armchair appears under her and she sits in it. Her body says whether she keeps watch or dozes. It shows in every character window, during a Focus only.

## Beats

| Beat | What plays | Timing |
|---|---|---|
| Sit down | The chair fades in as she sits down, then leans back into the watching pose | Chair 0.2 s; `chair_sit_down` 3 s, `chair_watch_in` 2 s |
| Watch | `chair_watch` loops: she faces the user | While the conversation or a press keeps her up |
| Tools run | She works on the tool panels (`tool-panels.md`) with the `tool_sit_*` clips, then watches again | From the watching pose; a one-shot in hand plays to its end first |
| Light doze | `chair_doze_in_01`, then `chair_doze_01` | After 2 min with nothing going on. A sleep-talk line plays as she comes to it |
| Deep doze | `chair_doze_in_02`, then `chair_doze_02` | After 5 min in all. A sleep-talk line plays as she comes to it |
| Wake | `chair_wake_01` from the light doze, `chair_wake_02` from the deep doze | 5 s, 3.7 s. Her eyes are open at 0.5 s and 1.1 s. Woken from the light doze by a turn, she goes to the watching pose at 2 s, with a 400 ms fade |
| Stand up | `chair_stand_up` with a stretch, then the chair fades out | 5.3 s; chair 0.2 s. From the deep doze she wakes first |

In `chair_wake_01` she starts awake, then nods back toward sleep before she watches. A wake by a press alone plays all of it; a turn leaves out the nod.

A turn that runs, speech still owed other than her sleep talk, a line from the backend in her bubble or a press on her keeps her awake or wakes her, and the quiet time starts again.

A message that finds her dozing gets a sleep-talk line at once; she stirs for 1.2 s, then wakes; once her eyes are open, and if the reply has not started, she says the waking line for that depth. With fillers off she wakes at once and says nothing in her sleep.

The cursor gaze is off while she dozes.

She sits once all of these have held for 1.5 s: she is standing, her body is free, an ambient clip plays and the launch Entrance is over. Apart from that nod, a one-shot plays to its end before the next beat; a doze or the watching loop is left at once. A tool call during a one-shot shows the ring at once, and she pulls the panel when the watching loop starts. A call that comes while she dozes waits out the stir of up to 1.2 s before the wake clip, or finishes the nod in hand.

From 0.2 s of `chair_wake_01`, as her eyes open, she shows the emotion in use for `wake_light` for 1.8 s, until 2 s where a wake by a turn moves her to the watching pose, then eases back to the face beneath over 400 ms. When `chair_wake_02` finishes into the watching loop, she holds the emotion in use for `wake_deep` for 3.5 s, then eases back over 2 s. Each wake face is her own choice for that kind first, then the emotion in `configs/filler.json` ([`configuration.md`](../../reference/configuration.md#the-emotion-of-a-line)); no emotion shows no wake face. No wake face shows while another face is held or reduced motion is on. The doze and wake lines show no face of their own, so a line's face cannot keep the wake face from showing.

Leaving the chair, dozing again or another clip reveals the face beneath over 250 ms; reduced motion, a model swap or teardown drops it immediately.

## Tool panels

Active tool panels ([`tool-panels.md`](tool-panels.md)) keep her awake: while they show, the quiet time starts again and she stays watching.

Panels that appear during a doze hold it for a 500 ms notice beat, then wake her silently into the seated tool work, with no stir, sleep-talk or waking line. From the light doze, `chair_wake_01` moves to the watching pose at 2 s as after a turn.

## Situations

| Situation | What she does |
|---|---|
| She sits on a window when the Focus starts | She stays there. The chair comes once she stands free. |
| She is picked up from the chair | She dangles and the chair fades out. Put down on the floor, the chair comes back and she sits again. |
| The backend moves her, or a Settings visit takes her | The chair fades out. She sits again once she stands free. |
| Nothing goes on for 2 minutes | Light doze. After 5 minutes in all, the deep doze. |
| She is tapped or patted in the light doze | She wakes with the touch's usual reaction. A touch that has a face shows it in place of the wake face. |
| She is tapped or patted in the deep doze, or on her way into it | She wakes and shows the wake face only, with no face, motion or mark for the touch, until that touch ends. A touch once her eyes are open gets its usual reaction, and so does a second one while she still nods off. |
| A reply carries an emotion or a motion | The face plays and the pose holds, as on a window. Its Reaction mark shows. |
| Tool panels appear while she dozes | She holds the doze for a 500 ms notice beat, then wakes into the seated tool work. |
| The Focus ends, by timer or End now | She stands up and the chair fades out. A panel in her hand goes back to the ring, and she pulls it again standing. |
| She leaves the chair while tools run | The tool clip ends with the chair, and she pulls the panel again where panels show. |
| A new Focus starts while she stands up | She finishes the clip in hand and sits again. |
| Step aside, a presentation, a locked screen | She leaves the screen as usual. Back from it during the Focus, she sits in the chair. |
| The chair or one of its clips does not load | She stays standing until the next Focus. |

## Size and place

The chair scales with the model's rest hip height and stands on her floor spot, so one size holds while clips change. No value is stored per model. The tool clips are authored for a window seat, so they load with her hips where the watching loop holds them. A press on the chair grabs her.

## Hands on the armrests

Each chair clip says when a hand rests on an armrest and where. Arm IK brings the wrist there with the model's own arm lengths, and the hand keeps the turn the clip gave it. The correction comes in and leaves over 6 frames at 30 fps. A resting wrist moves to the next clip's point over the same 6 frames, a cut lets the correction go as the chair fades, and a tool clip lets it go over its first 6 frames.

## Marks

`zzz` shows as she falls asleep and about every 30 s while she dozes. `exclamation` shows as she starts awake from the light doze. The Reaction marks switch turns both off.

## Reduced motion

The chair and the watching pose show at once, with no sitting down, dozing, standing up or marks. Turned on while she dozes, it puts her in the watching pose at once. When the Focus ends, the chair and the pose leave at once.

## Art

Arm Chair 01 with cream fabric and brown wood, and a plush cushion squished behind her back, in soft toon shading with a thin outline. Sources and licences are in [`public/props/armchair.PROVENANCE.md`](../../../public/props/armchair.PROVENANCE.md).
