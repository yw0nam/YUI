# Settings stage
The settings window is her stage. A stage area sits on its left and holds her name and her state. The stage is a column on the window's left, on `--yui-stage-bg`, with the panel beside it. Its top is the stage spot: the largest 2:3 box that leaves the foot 80px and the panel 480px, from 373 × 560 to 600 × 900 in whole px, so her 341px input always fits. The column is the spot's width and follows each step of a window resize. The window opens at 1160 × 680 below the title bar, where the spot is 400 × 600, and its minimum is 880 × 640. A panel 480px wide or less takes its narrow layout, and the stage foot stays 80px tall at every legal window size. The foot names the window's own character, the bound one or else main's, at the title size (600) over her window state in Text mute, in the words of her character header item; while that character has an active Mood (and the Mood switch is on), a third line shows the Mood label in Text dim (500) and, when a reason is present, the reason in Text mute after a `·`, ellipsized on one line, with tightened line heights (name 1.04, state 1.12, Mood 1.15) that keep headroom at 140% text. The Mood's strength word is the one read when the foot last drew: it redraws on a store change, a switch change, window focus and the floor crossing. Under 680px tall, a foot with no Mood keeps its one-line fold (the name at the head size with the state after a `·`), while a foot with a Mood folds to two lines (that row, then the Mood line below it). When a reason is present, the Mood line is a button (`aria-haspopup="dialog"`, `aria-expanded`) whose popover opens to the right of the foot over the settings panel, anchored to the whole foot so it never overlaps the stage spot where her window docks, shifting vertically inside the window if needed; the popup holds the label and the full wrapped reason and transitions with `--yui-dur` and `--yui-ease` from the foot side (opacity only under reduced motion). With an empty reason, the label renders alone with no button and no popover. The stage's tuning values (the stay chance, the last backend emotion's decay, the travel time and the carry distance) have defaults in the `stage` section of `configs/avatar.json`. The backend may also receive an opt-in `settings opened {page}` event, which is off by default and switched in Proactive › Advanced; the backend decides whether she says anything.

She visits when the settings window opens, and she returns home when it closes. Her entry comes from the entry set for her last backend emotion, as the table below sets it. Once she is set down she plays one entry clip of that set, picked at random and never the set's last one twice in a row, then idles. By default, after 30 minutes without a new emotion, her emotion decays to neutral. A backend that sends no emotion is always neutral. The client holds this table and computes no mood of its own.

| Entry set | Emotions | Entry clips |
|---|---|---|
| Glad | happy, surprised | `excited`, `hi_01`, `peek_in`, `gaow` |
| Plain | neutral, relaxed, curious, thinking, and any emotion no entry set lists | `hi_02`, `bow`, `peek_in`, `calm`, `peek` |
| Glum | sad, sleepy, embarrassed | `stretch`, `idle_10` |
| Sulking | angry | with a default probability of 60% she stays on the desktop and plays `sulk`, and nothing on the Settings stage explains it; otherwise she visits and plays `sulk` on the Settings stage |

On her own monitor within `carry_full_pt`, 1200pt by default, she is carried. The `drag` motion crossfades in, the window holds still for 200ms, then it moves in 600 to 900ms by distance on an ease-in-out curve, slow at the start, faster through the middle, slow again on arrival, with her facing front. Her window's size and her framing ease on the same curve to the spot's and the stage's, her feet on the eased path, so she arrives filling the spot; when she vanishes, or fades under reduced motion, both change while she is hidden. She is set down with no landing bounce, and the next motion crossfades from `drag`. The window is usable at once. Farther away or on another monitor she is picked up the same way, vanishes in a short fade and appears with the landing bounce. Under reduced motion she fades out and fades in, with no pickup. Motion switches blend with the mixer's crossfade; opacity fades only vanish and appear. Reactions use ease-out curves, and motion never blocks input.

`peek_in` and `peek` play at the panel edge: the stage peek pin holds her hips beyond her window's right edge, 0.06 and 0.12 of her height, eased in during the carry. `peek_in` plays to its end and `peek` hands over to idle at 11.5s, and the pin eases back to the centre over 600ms. Under reduced motion it snaps.

Closing the settings window carries her home to her spot at her desktop size and framing, as she left it, or, when it is far or on another monitor, she vanishes and appears there; she is set down and idles with no clip. Minimizing returns her too, and restoring the window brings her back onto the stage. Losing focus keeps her docked. If her monitor is gone, she lands on the floor line of the nearest monitor.

While the settings window is open, she is docked into it as a native child at normal level: her window is the stage spot, her feet on the stage foot's top line, and it follows the spot live as the settings window resizes. She fills the column: the stage frames her by her height alone, head-on, without her wheel zoom, so every model stands about 90% of the column's height. Neither the wheel, Ctrl+wheel nor Shift+drag changes her on the stage, and neither her stored zoom and angle nor a stage size is saved. On macOS she follows the window with no lag, and other apps can cover both windows. Her speech bubble and text input stay with her while she is docked, so the user can talk while changing settings. Closing settings undocks her, and focus returns as it does for any closed window. On Windows she follows the settings window's moves and stays above other windows.

Whoever moves her owns her. If the user drags her or an agent moves her while she is on the stage, she leaves it and stays where she is dropped, and that settings window does not bring her back until it closes or minimizes. She takes her desktop size back, about her window's bottom centre: at a drag's drop, before the drop settles, and before an agent's move. If the settings window opens while the user drags her or an agent command runs, she stays where she is that time.

She reacts once when she enters a settings page, and again when a shown change (body, voice or pace) appears. Then she idles. Fast page flicks skip the reaction. The other reactions use existing clips.

| Page | Reaction |
|---|---|
| Connection | `thinking` |
| Voice | `happy` |
| Persona | `calm` |
| Body | a model spin, done in code |
| History | `thinking` |
| Together | `laugh` |
| Listening | the `curious` emotion |
| Permissions | `cover_eyes` (new clip) while screen watch is off |
| Proactive | Less: `sleepy`; Normal: `idle`; More: `idle_lively` |
| Motion | previews the motion she plays |
| General | a wave clip |
