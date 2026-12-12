# Tool panels
While a turn uses tools, stylized 3D panels stand for the kinds of work: a web page, a terminal, a file explorer. They orbit her waist in the character window's own scene on a thin ring line, and she works on one in front of her. A panel shows no query, URL, command or output. It is staging of the call's kind, and her words stay the backend's.

## What shows when

A kind joins the ring on its first call in a turn. The ring keeps the order its kinds joined in.

She pulls the panel of the newest call's kind in front of her and taps it until she speaks, the turn ends, or another kind swaps it. Pauses between calls and a failed mark do not stop the tap. Another kind returns the panel in hand along the ring and pulls the new one.

She puts the panel back when she speaks, on every transport, and the ring and panels fade out when the transport's turn ends. No timer puts a panel away.

Panels show only while she stands. A drag, a perch, a peek, a walk or a climb hides them at once, and standing again in the same turn brings the same ring back.

A failed call dims its kind's panel and draws a cross badge on it. The mark fades in over 140 ms, so it does not flash on, and stays until the next call of that kind starts or the panels leave.

One device-wide switch, Settings › Motion and desktop → Show tool panels, defaults on. With it off, panels do not show.

While panels show, the status label draws no tool segment and keeps its tool state, so the running tool is back the moment they leave. A backend cannot read or change the switch.

## Dominant hand

Each character has a dominant hand on Settings › Body, Right by default or Left. It is the hand she pulls, taps and pushes a panel with. A backend cannot read or change it. Her tool clips play mirrored for Left, and the layout is the Right layout reflected left to right: the spot in front of her and the spot at her side are on her left, the ring starts at the mirrored angle, and the terminal and files panels trade sides. The ring turns the same way at the same speed for both hands. Panel art is never mirrored.

A change takes effect when the next ring opens. A ring that is showing keeps the hand it opened with. For Left the chip column stands on the other side of the window, at the avatar's upper left (`chip-column.md`).

## Ring line

The ring line is drawn lighter than a panel's edge: a 2.2 mm line at 0.62 opacity over a 3.8 mm one at 0.34. It reads as the panels' track and does not cut across her body.

## Timings

A kind joins in 200 ms, opacity and scale from 0.95 to 1. Everything fades out on the ease-out curve in 200 ms on every way out — turn end, Stop, a lost socket, her leaving the standing posture, or the switch.

While exiting, each panel holds its last pose. A tool clip cut by exit or another motion fades her arm out over 300 ms.

The pull takes 1.17 s and the push 1.4 s. The tap loops for 3.6 s with four fingertip contacts, each showing a 350 ms ripple on the panel that spreads on an ease-out curve: quick off the fingertip and gone before the next contact. The ring turns one revolution in 20 s and keeps turning while she holds a panel.

## Reduced motion

The ring stands still at 0 rad (web in front, terminal and files beside her) and no tool clip plays. Panels join and leave with opacity only, and the held panel shows a mark. With Left, the terminal and files panels trade sides and the ring stays at 0 rad with web in front.