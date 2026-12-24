# Tool panels
While a turn uses tools, stylized 3D panels stand for the kinds of work: a web page, a terminal, a file explorer. They orbit her waist in the character window's own scene on a thin ring line, and she works on one in front of her. A panel shows no query, URL, command or output. It is staging of the call's kind, and her words stay the backend's. A failed or 10 s call turns her puzzled in a loop, and the next success leaves it through a solved clip with a question mark, a light bulb and a staged face.

## What shows when

A kind joins the ring on its first call in a turn. The ring keeps the order its kinds joined in.

She pulls the panel of the newest call's kind in front of her and taps it until the turn ends or another kind swaps it. Speech does not put it back: she keeps holding and tapping it while she talks. Pauses between calls do not stop the tap. A failure or a 10 s call of the held kind starts the puzzled loop instead, but only while she is free for an in-turn reaction: not away, not moved by the avatar executor or held by locomotion, and with no speech still owed. Speech cuts a puzzled reaction back to the tap. Another kind returns the panel in hand along the ring and pulls the new one.

While her speech is still owed she looks at the user, and her gaze returns to the panel when it ends. Whether speech is still owed is the playback layer's audio-owed report, on every transport. The ring fades when the turn has ended and no speech is owed. A turn that ends owing speech pushes the held panel back along the ring and looks at the user, and the ring and panels keep showing until that speech ends, then fade. No timer puts a panel away.

Panels show while she stands or sits on a window. A drag, a peek, a walk, a climb or a fall hides them at once, and the same ring returns when she stands or sits on a window again in the same turn. In the armchair (`armchair.md`) no panel shows.

A failed call flashes a cross badge on its kind's panel and dims the panel. A call that finishes without error flashes a centered check badge in the `Ok` tone, with no dim. Both marks show on a held panel and on a ring panel alike, and neither stays pinned on the ring: the mark fades away and the panel returns to its plain card. A mark of the opposite outcome replaces the one showing. The puzzled loop still tracks failures of the held kind.

One device-wide switch, Settings › Movement → Advanced → Show her using tools, defaults on. With it off, panels do not show.

While panels show, the status label draws no tool segment and keeps its tool state, so the running tool is back the moment they leave. A backend cannot read or change the switch.

## While she sits

On a window she plays the seated twin of each tool clip, `tool_sit_*`. A twin has the length, beats and contact frames of its standing clip, so every frame and timing below holds for both.

The ring circles her waist just above her lap: 13 cm over her hips on `AvatarSample_A`, scaled like the ring. At hip height, where it circles while she stands, the panels would pass through her thighs.

Ring and held panel hang on her hips as she sits, so they stay with her when the window moves and fit a model of other proportions. The spots at her side and in front of her lean back with her shoulder, 3.7 cm on `AvatarSample_A`. Arm IK brings her fingertip onto the panel with the same weights as while she stands.

When she takes or leaves a seat while a tool runs, the panel in her hand goes back to the ring and she pulls it again in the new posture.

## Dominant hand

Each character has a dominant hand under Settings › Character → Advanced → Dominant hand, Right by default or Left. It is the hand she pulls, taps and pushes a panel with. A backend cannot read or change it. Her tool clips play mirrored for Left, and the layout is the Right layout reflected left to right: the spot in front of her and the spot at her side are on her left, the ring starts at the mirrored angle, and the terminal and files panels trade sides. The ring turns the same way at the same speed for both hands. Panel art is never mirrored.

A change takes effect when the next ring opens. A ring that is showing keeps the hand it opened with. For Left the chip column stands on the other side of the window, at the avatar's upper left (`chip-column.md`).

## Ring line

The ring line is drawn lighter than a panel's edge: a 2.2 mm line at 0.62 opacity over a 3.8 mm one at 0.34. It reads as the panels' track and does not cut across her body.

## Puzzled reaction

A call of the held kind that fails, or that runs 10 s, starts a 7.2 s loop: two taps, a head tilt, five quick fingertip pokes, folded arms and a pondering tilt, in four beats ending at f46, f96, f140 and f216. Her face in the loop is picked at random between curious and thinking. It goes on at the first tilt (f46) and holds until she leaves. A question mark beside her head shows in the two tilt beats, f55–94 on her free hand's side and f148–195 on her held hand's side, drawn like the ring line.

When the next call of that kind succeeds, she leaves at the end of the beat she is in, through the authored `tool_solved` clip (6.2 s): a raised finger, five fast taps and three slow ones, then a satisfied pose that ends in the tap pose, and she taps as usual. A light bulb shows beside her free hand from f8 to f33, with three rays drawn outward once over 240 ms. Her satisfied face is happy at 0.6 from f128, held 1.5 s and eased to rest over 1 s.

A new turn, a call of another kind, Stop, a drag, hiding the panels or speech cut the reaction back to the tap, and a cut never reads as the success. An Express cue wins over her face here. A left-handed character plays both clips mirrored and every mark is placed mirrored.

Under reduced motion no clip plays. A virtual loop clock runs while she is puzzled, and the question mark shows in the same two windows by opacity only. On a success the mark goes, the bulb shows for 1 s with its rays, and the happy face goes on at once.

## Timings

A kind joins in 200 ms, opacity and scale from 0.95 to 1. Everything fades out on the ease-out curve in 200 ms on every way out — turn end, Stop, a lost socket, her leaving a posture that shows panels, or the switch. The ring and the panels fade where they are.

While exiting, each panel holds its last pose. A tool clip cut by exit or another motion fades her arm out over 300 ms.

The failed cross and the done check each fade in over 140 ms, hold 700 ms and fade out over 300 ms. The same outcome arriving again on the panel restarts from its current opacity, so it never dips; the opposite outcome replaces it.

The pull takes 1.17 s and the push 1.4 s. The tap loops for 3.6 s with four fingertip contacts, each showing a 350 ms ripple on the panel that spreads on an ease-out curve: quick off the fingertip and gone before the next contact. The ring turns one revolution in 20 s and keeps turning while she holds a panel.

The puzzled loop runs 7.2 s in beats ending at f46, f96, f140 and f216; she leaves at the first beat end after a success, through the 6.2 s `tool_solved`. A held call turns puzzled after 10 s. A reaction mark fades in over 200 ms and out over 160 ms, its bulb rays draw over 240 ms, and the satisfied face holds 1.5 s before a 1 s ease to rest.

## Reduced motion

The ring stands still at 0 rad (web in front, terminal and files beside her) and no tool clip plays. Panels join and leave with opacity only, and the held panel shows a mark. With Left, the terminal and files panels trade sides and the ring stays at 0 rad with web in front.