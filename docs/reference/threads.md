---
description: "The contract for Threads in YUI: the routes, the store rules and the storage of outside conversations."
---

# Threads

A Thread is an outside conversation that a producer posts for the user to read. A Thread has an id, source, state, and entries. YUI keeps no answer path: replying to the source is the backend agent's job, through its own integrations.

Threads are app-wide. A Thread update gives the main character a turn only through [Thread turns](#thread-turns). Producers connect to YUI. YUI never connects to a producer.

## Listener and paths

Threads use the existing loopback ingress and its **Signals from other programs** switch, with no additional port.

Host and Origin checks run first. An invalid Host receives 421, and a foreign Origin receives 403.

The store lives for the whole app. Routes exist while the listener runs.

Turning **Signals from other programs** off takes effect for Threads at the next launch.

The only route is `PUT /threads/<id>`. Every `/presets/<id>/threads…` path receives 404. Unknown paths under `/threads` receive 404.

Thread ids contain 1 to 128 ASCII letters, digits, `_`, `-`, `.`, or `:`. Invalid, empty, or missing ids receive 404. Ids are opaque keys, not secrets.

## `PUT /threads/<id>`

Only PUT is accepted. Another method receives 405.

The body is a JSON object of at most 64 KiB. Unknown fields are ignored. Any broken field rule receives 400 and leaves the store unchanged.

Optional `label` and `entries` treat JSON `null` as absent.

| Field | Rule |
|---|---|
| `source` | Required non-empty string, at most 64 code points |
| `title` | Required non-empty string, at most 200 code points |
| `label` | Optional string; over 120 code points, cut to 119 plus `…` |
| `state` | Required: `working`, `input-required`, `completed`, or `failed` |
| `entries` | Optional array, at most 20 entries, each `{role, text}` |

### Entries

`role` is `agent`, `user`, or `system`. `text` is non-empty and at most 16384 code points.

The store appends the entries and stamps each one with `at` in epoch milliseconds. It keeps the newest 50.

The Thread's `entry_count` is how many entries were ever appended to it. It keeps counting past the newest-50 limit, so it shows how many entries are new, which `entries` alone cannot once it is full. A Thread replayed from a line without it reads 0.

### Response

A valid PUT receives 200 with `{"updated_at": <epoch ms>}`. The first PUT creates the Thread with `created_at` equal to `updated_at`.

## Storage and expiry

Files live at `<app_data_dir>/threads/threads_YYYY-MM-DD.jsonl`, beside the activity record's `activity/` folder.

Each change appends the full changed Thread as one JSON line through the shared date rotation helper, in the log timezone.

Files retain 14 days. The helper prunes on the first write after each launch and on each date change.

At startup, files replay in date order. The last valid line for each id wins, malformed lines are skipped, and fields a line holds beyond the Thread's own are ignored. Only Threads with `updated_at` within the last 14 days load.

Every change also removes Threads older than 14 days from memory.

The store targets 200 Threads at startup and after updates. It evicts the oldest by `updated_at` (highest id first on ties), except `input-required` Threads and the Thread from the latest update. Protected Threads may exceed the cap.

Disk writes are best-effort. A failed append logs `threads_append_failed`, and the change still succeeds.

The state lock orders mutation, revision increase, and disk append. Disk order equals revision order. After unlocking, the store emits its snapshot. Event delivery can reorder snapshots; consumers keep the highest revision they have seen.

## Commands and event

`threads_snapshot()` returns `{revision, threads}`, with Threads sorted by newest `updated_at` first.

Each Thread contains `id`, `source`, `title`, optional `label`, `state`, `entries`, `created_at`, `updated_at`, and `entry_count`.

Optional `read` is `true` when the user marked the Thread read in the Threads window since the producer's last PUT. It is omitted otherwise. Every PUT clears it.

Each stored entry contains `role`, `text`, and `at`.

Every successful change increases the revision and publishes `threads-snapshot` to every window. The event has the same shape as `threads_snapshot()`.

Revision starts at zero on app start.

`thread_read(id)` marks the Thread read and returns success or an error string naming the broken rule. It leaves `updated_at` unchanged, and a repeat changes nothing.

## In the app

Main's pet window and the Threads window each listen to `threads-snapshot` and read `threads_snapshot()` once, keeping the highest revision. Main draws the Threads chip from it. The Threads window draws its list and thread pane. The thread pane shows the Thread's head, state and entries, and has no answer field.

A Thread waits while its state is `input-required` and it is not read. Main's Threads chip counts the waiting Threads.

The thread pane's Mark read button appears on a waiting Thread. It calls `thread_read` and moves the selection to the next waiting Thread in the list. A read Thread leaves the Waiting filter and stays under All.

Main's Threads chip hides while the Threads window is open.

The Threads window renders each entry's text as Markdown with the speech bubble's renderer, which keeps only the elements Markdown produces. It shows images from `https` URLs only.

A picked Thread and a fresh open start at the newest entry. A new entry follows a reader at the bottom and leaves a reader above it in place.

The main character's backend reads Threads through `yui.threads.list` and `yui.threads.search` in a `yui_run` script, the `threads:` client-context line and the `threads attached:` block.

### Attach to chat

The thread pane's Attach to chat button sits beside Mark read. It adds a chip naming the Thread to the main character's chat input. Several Threads can be attached at once, and attaching opens a closed input.

The input is the unified chat composer while unified chat shows. Otherwise it is the character window's input, or its popped message window.

The button reads Attached while the chip is in the input. A second press takes the chip off, as the chip's × does.

A send, typed or spoken, carries every chip the input showed as that turn's [`threads attached:`](./client-context.md#threads-attached) block, and the chips clear. The sent message's bubble shows them. A Thread attached after the send stays for the next one. A failed send puts the chips back, and a failed typed send also puts its text back.

In unified chat, while any chip is attached, a send goes to the main character, the only character that reads Threads. The other cast chips and everyone are disabled, the @ list offers only her, and a hint above the input says why. A typed `@name` for anyone else is refused with that hint.

## Thread turns

Thread turns is the device-wide setting `yui.thread-turns`: `off` (the default), `notable`, or `every`. It decides which Thread updates give the main character a signals turn. A change applies without a restart.

While noticing takes over, a Thread group that Thread turns produces goes out as any news does: it asks the news timing question and waits for the answer (see [Noticing](noticing.md)). With Thread turns `off`, a Thread's arrival gives no turn, and its title is still among the waiting Threads that noticing sends.

Main's pet window compares each Threads snapshot with the one before. The first snapshot it sees is the baseline and gives no turn, so Threads kept on disk do not replay at launch. Every snapshot updates what was seen, whatever the level, so turning the setting on gives no turn for earlier updates.

| Level | A Thread gives a turn when |
|---|---|
| `off` | Never |
| `notable` | Its state becomes `input-required` (`thread.input_required`) or `failed` (`thread.failed`) |
| `every` | A new entry has role `agent` or `system` (`thread.entry`) |

The new entries are the newest ones, as many as `entry_count` grew. A Thread absent from the previous snapshot starts with no state and no entries. Under `notable`, a Thread that stays `input-required` and a Thread becoming `completed` give no turn. Read marks give no turn at any level.

### The signal group

Each Thread that gives a turn becomes one signal group with `delivery: "batched"`. It waits in the batch buffer like a `/signals` group ([Signals ingress](./signals-ingress.md#batched)). Its `event_id` is `thread:<id>`, so a newer group for the same Thread replaces a buffered one.

`source` is the Thread's source, `occurred_at` its `updated_at`, and `label` its title, cut at 120 code points like a producer's label. No signal chip shows for these groups. The group holds one item:

| Field | Value |
|---|---|
| `thread_id` | The Thread id |
| `title` | The title on one line |
| `label` | The label on one line; only when the Thread has one |
| `state` | The Thread state |
| `last` | `{role, text}` of the newest entry, its text on one line and cut at 160 characters; only when the Thread has an entry |

Thread turns run in main's pet window only. Threads reach the client only while the ingress listener runs, and while **Signals from other programs** is off every group is dropped. Turning Thread turns off stops new groups; groups already buffered still go.

### Withdrawn groups and reactions

A buffered `thread.input_required` group is dropped when the Thread leaves `input-required` before delivery, or the Thread is gone. A `thread.failed` group for the same Thread stays. The read mark drops no group.

While the Thread reactions switch is on, every Thread turn group stays held in the batch buffer, counted or not: no lull send, bound send, catch-up or drain carries it.

A group the bus refuses stays held for the next reaction. A fired group that the dispatcher returns to the buffer is released from the hold and leaves by normal delivery; a newer group for that Thread is held again.

The five-group cap of the batch buffer can still push a held group out of the five groups with items, leaving it as an overflow title.

The holds follow the snapshot. A Thread that leaves it releases its group to normal delivery, and so does the switch going off. A Thread marked read stays in the snapshot, so its group stays held.

When a Thread reaction finishes, every held, buffered group leaves together as one `signals.batch` turn, so the line, the sit and the speech play before it ([Thread reactions](#thread-reactions)).

That turn skips the proactive gap, and after a tap it skips the presence wait too. After a count or wait, the turn returns to the buffer if the user is away. When signals are off, or the bus refuses the turn, the groups stay held for the next reaction.

## Thread reactions

Thread reactions is the device-wide switch `yui.thread-reactions`, on by default. It is the **Sit on Threads when they pile up** row on **Talk first**, and it does not depend on **Signals from other programs**. Turning it off releases every held turn group, clears the pending cause and stops a reaction in progress; a chip tap then only opens the window.

A Thread update alone gives no reaction. The Threads chip redraws and wiggles; no line, window, seat or Thread turn follows. `completed` and `failed` alone never start a reaction.

A reaction is client-side and sends nothing to the backend itself. It ends by firing the held turn groups, when Thread turns gave some ([Withdrawn groups and reactions](#withdrawn-groups-and-reactions)). A Thread turn still reaches the backend whether or not a reaction plays.

### Causes

A reaction starts on one of three causes.

| Cause | Starts when |
|---|---|
| `tap` | The user taps the Threads chip. |
| `count` | The chip's count of counted Threads reaches N on the rise; it starts again only after the count fell below N. |
| `wait` | One counted Thread has waited T minutes, once per Thread per wait. |

A counted Thread is one the chip counts: a waiting Thread. Marking a Thread read takes it out of the count, drops its wait, and stops a wait reaction for it.

The thresholds are the device-wide setting `yui.thread-reaction-thresholds`, two rows under the switch in that group's fold. N is Off, 2, 3 or 5, default 3. T is Off, 5, 10 or 30 minutes, default 10. With both Off the chip tap is the only cause.

While the switch is off the rows dim and stay editable: the fold's summary reads Off, and a line at the top of the fold says the rows apply once the switch is on.

The first snapshot after launch is the baseline: it starts no count. A Thread already waiting at launch reaches its wait T minutes after launch if it still waits.

A count or wait reaction stays pending while the user is away or a hold is active (Rest, Focus, an Active hours `off` span, Step aside, a presentation or the screen lock). If a hold starts while the reaction is running, the reaction stops and runs again after the hold ends. A tap does not wait.

A cause arriving while a reaction runs waits in one slot and runs after it. A tap replaces a pending count or wait; a count or wait never replaces a pending tap. A pending or running tap is cancelled when the Threads window closes.

### Window states

The reaction reads the Threads window when it runs.

| State | Meaning |
|---|---|
| Closed | The window has no open request from main. |
| Covered | The window is open, and `list_windows` either does not hold it or lists a window in front of it that overlaps it. |
| Open | Otherwise. |

While it is on screen, the Threads window is a perch target, and its rect is the visible panel, inset by the window's 8-point transparent margin on every side. A hand drop, a stroll jump, a fall and `yui.look.perch_targets()` all see it.

### Steps

Each reaction runs its steps in order. A step is skipped when it does not apply.

| Window | Steps |
|---|---|
| Closed | A `threads_open` line, the window grows out of the chip's slot with a jelly, then she sits |
| Covered | A `threads_raise` line, the window comes to the front without focus and hops, then she sits |
| Open | She sits |

A tap plays no line and opens nothing: the chip has already opened the window, so she only sits.

A line is drawn from a shuffle bag of its pool. An empty pool gives no line. With the **Fillers while thinking** switch off, the pool is empty, so no line plays and she goes straight to the window. The line plays to its end. An interrupt, abort or dispose of speech cuts it and stops the reaction.

The window opens or rises without keyboard focus. An open from a closed window selects a Thread: for a wait reaction the Thread that waited out T, for a count reaction the newest counted one. A raise, or an open of a window already shown, changes no tab and no selection.

She sits on the Threads window with `sit_on_window` and lands with a short bounce, unless she already sits on it. A failed sit logs `reaction_sit.failed` and drops the reaction. Under reduced motion the jelly, the hop and the landing do not play.

The expression is always `curious`. When the reaction finishes, every held, buffered turn group fires as one turn. After `touch_emotion_hold_ms`, her face returns to the face still held underneath, if any. Otherwise it returns to her resting face (the Mood in force, else neutral). This happens even if speech is still owed.

### Running one at a time

One reaction runs at a time. It waits while she is not free: the avatar executor missing or busy (she is dragged or moved by an avatar command), a turn in the pipeline, or speech owed. While it waits, the client checks again every second; a count or wait also checks presence.

A running reaction checks after each wait that its cause still holds: the switch is on, a tap's window did not close, a wait's Thread is still counted, a count still has counted Threads. Otherwise it stops and fires nothing; the held groups stay held for the next reaction.

A tap whose window is not listed yet — the chip's open is still in flight — goes back to the slot and retries every second; after ten unlisted tries it is dropped.
