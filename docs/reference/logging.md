---
description: "The logging convention of the YUI code base: namespaces, events, fields and levels."
---

# YUI Logging Convention

The logging convention covers all TypeScript in `src/` and all Rust in `src-tauri/src/`. Each area has its own table of namespaces, events, fields, and levels.

Read it when you add a log line, or when you need to know which module wrote one and at which level.

::: warning
The message is an event name such as `backend_call`. Fields carry the detail.
:::

## Principles

- Every log line goes through the project logger: `createLogger(namespace)` from `src/logger.ts` in TypeScript, the `log` crate macros (`log::info!`, etc.) in Rust. Raw `console.*`, `println!`, and `eprintln!` are forbidden.
- The message is a stable event name: `snake_case`, no spaces, present-tense identifier (e.g. `backend_call`, `vrm_loaded`, `state_change`). `pnpm logger:check` (CI) refuses any other shape.
- Context is a single structured object of named fields, not interpolated prose. Errors are carried as `error: String(err)` (TypeScript).
- Messages and field values use English. A free-text sentence never takes the message position, because the fields carry the detail.
- Failure variants use a dotted sub-event name (e.g. `tier1.render_error`, `backend_call.unexpected_error`).

## Namespaces

Namespaces are `kebab-case` and flat, with one logger per module. Each namespace matches its module's file name.

A namespace may differ from its file name only in the file that `KNOWN` in `scripts/ci/logger-namespace.mjs` pairs it with.

| File | Namespace |
|---|---|
| `motion-controller.ts` | `"motion-controller"` |
| `tts-pipeline.ts` | `"tts-pipeline"` |
| `dispatcher/backend/backend-caller.ts` | `"backend-caller"` |

## Levels

| Level | When to use | Examples |
|---|---|---|
| `error` | An operation failed in a way that is user-visible or affects state/data | `start_motion`, `backend_call.unexpected_error` |
| `warn` | Recovered or degraded: a fallback was taken, malformed input dropped, an optional path skipped | `mouth_expression_missing` |
| `info` | State transitions and lifecycle milestones | `vrm_loaded`, `state_change`, `fire`, `turn` |
| `debug` | High-frequency or per-item detail | per-segment `synth`, per-frame work, poll ticks |

Noticing writes `decision`, `decision_failed`, a failed `decision_call`, `reason_ended`, `reason_rested`, `news_timing` and `delete_incomplete` at `warn`. Release builds keep `warn` and above, and the week of use is read from these lines.

## Turn gate events

`dispatcher/core/turn-gate.ts` logs at `info`.

| Event | Fields | When |
|---|---|---|
| `turn_hold` | none | Another window holds the turn lock, so this window waits. |
| `turn_granted` | `waited_ms` | The waiting window received the lock after that many milliseconds. |

## Waiting list events

`dispatcher/dispatcher.ts` (namespace `dispatcher`) logs at `info` as self-started candidates wait and go out.

| Event | Fields | When |
|---|---|---|
| `waiting_add` | `id`, `event_name`, `cls` | A candidate that cannot speak now entered the waiting list. `id` is its short id (`w1`, `w2`, …). `cls` is its class: `now`, `scheduled` or `room`. |
| `waiting_release` | `ids`, `signals` | A free slot took the waiting entries `ids` in rank order and `signals` drained batched signal groups as one turn. |

## Suspension events

A character window logs at `info` as Step aside or the screen lock suspends and resumes it.

| Namespace | Event | Fields | When |
|---|---|---|---|
| `screen-lock` | `lock_change` | `locked` | The OS reported the screen locked or unlocked. |
| `screen-lock` | `screen_lock_read_failed` | `error` | The first read of the lock state failed, so the window stays unlocked until the next OS event (`warn` level). |
| `renderer` | `frame_loop_suspend` | `drawn` | The frame loop stopped. `drawn` counts the frames drawn since the window started. |
| `renderer` | `frame_loop_resume` | `drawn`, `suspended_ms` | The frame loop started again after `suspended_ms`. A `drawn` equal to the one at the suspend means no frame was drawn in between. |

## Drop events

`dispatcher/dispatcher.ts` (namespace `dispatcher`) logs a `drop` line for every trigger it drops before its backend call, and for every waiting entry that leaves the list without speaking. It also logs one for every backend call that failed. Fields: `event_name`, `reason`, `seq_id`.

The level comes from the reason:

| `reason` | Level | When |
|---|---|---|
| `guardrail_drop` | `info` | The per-source debounce refused the fire. A candidate the hourly cap refuses waits instead. |
| `not_configured` | `warn` | The backend call failed: no endpoint is configured. |
| `parse_error` | `warn` | The backend call failed: the reply could not be parsed. |
| `network_drop` | `warn` | The backend call failed on the network. |
| `network_stall` | `warn` | The backend call stalled past its deadline. |
| `http_4xx_drop` | `error` | The backend answered the call with an HTTP 4xx. |
| `superseded_by_user` | `info` | A user message still in the bus when another user message took the turn. |
| `skill_too_large` | `warn` | The turn's skill body was over its size cap, so the turn was not sent. |
| `degraded_drop` | `warn` | A non-user turn reached the gate during the degraded state. |
| `addressed_cap` | `info` | The third addressed turn in a row without a user turn, at arrival or when a waiting one would go out; the cap is `rate_limit.addressed_chain_max`. |
| `waiting_evicted` | `info` | A keep rule pushed the entry out of the waiting list: a newer idle cue with the same cue id, a fourth screen reaction, or the eleventh entry (the lowest class, then the oldest, leaves). |
| `waiting_expired` | `info` | The entry's wait ended: an idle cue, gesture reaction, screen reaction or `noticed` line at the next user activity; a first meeting or addressed line at the end of its local day; a schedule cue after its grace window; a relation shift after 30 minutes or with Relations off; or a `noticed` line once it can no longer be sent. |

`recentDrops(n)` returns the last n records.

Turning Relations off leaves any shift already waiting for the cross-window turn lock eligible to go out.

### Hook failure

`dispatcher/dispatcher.ts` (namespace `dispatcher`) also logs `turn_hook_failed` at `warn`, with the field `error`. It does so when an `onTurnClosed` subscriber throws. The turn summary is logged before the hook runs, and the pump goes on.

## Relation events

`io/chat/tools/relation.ts` (namespace `relation`), `io/bridge/inbox/relations-rpc.ts` (namespace `relations-rpc`), the **How she feels** row on the Character tab and the Build relations switch (namespace `quick-controls`, in the settings window), and `features/relation-shift/ambient/relation-shift.ts` (namespace `relation-shift`, in the pet window) log at `info`.

| Event | Fields | When |
|---|---|---|
| `relation_rated` | `target`, `delta`, `attitude`, `clamped` | A `rate_relation` call reached the store. See the field notes below. |
| `relations_replaced` | `targets` | An ingress `PUT /relations` replaced the window's store; `targets` lists its keys. |
| `relation_set` | `target`, `value`, `attitude` | The user released a Relations slider at a value other than the stored one. See the field notes below. |
| `relations_toggle` | `enabled` | The user flipped the Build relations switch. |
| `mood_toggle` | `enabled` | The user flipped the Show mood switch. |
| `relation_shift` | `from`, `to`, `cause`, `steps` | Her relation toward the user crossed into another attitude. See the field notes below. |

Field notes for `relation_rated`:

- `target` is `user` or a preset id.
- `delta` is the change applied after the daily cap and the range.
- `attitude` is the attitude after it.

Field notes for `relation_set`:

- `value` is the slider's value.
- `attitude` is the attitude the store holds after the set.

Field notes for `relation_shift`:

- `from` and `to` are the attitude before and after the crossing.
- `cause` is `backend` for a `rate_relation` change, `replace` for an ingress `PUT /relations`, or `preview` for a user slider crossing.
- `steps` is the number of attitudes crossed.

## Addressed events

`io/chat/tools/address-character.ts` (namespace `address-character`), `features/addressed/dispatcher/addressed-producer.ts` (namespace `addressed-producer`), and `features/addressed/dispatcher/addressed-source.ts` (namespace `addressed-source`) log at `info`.

| Namespace | Event | Fields | When |
|---|---|---|---|
| `address-character` | `character_addressed` | `to` | An `address_character` call recorded the reply's recipient. `to` is the named preset id. |
| `addressed-producer` | `fire` | `to` | The producer emitted the character-addressed event for a closed, spoken reply. |
| `addressed-producer` | `no_text` | `to` | The closed addressed turn left no transcript entry to carry. |
| `addressed-source` | `fire` | `from` | The addressed source pushed an `addressed.character` candidate for this preset. |
| `addressed-source` | `push_rejected` | `from` | The bus refused the addressed candidate. |

## Routed user turns

`features/unified/dispatcher/routed-user-source.ts` (namespace `routed-user-source`) logs at `info`. The done signal logs nothing.

| Namespace | Event | Fields | When |
|---|---|---|---|
| `routed-user-source` | `fire` | `mention` | The routed source submitted a user turn for a message the unified chat window sent to this preset. |

`mention` is `character`, `everyone` or `none`.

## Unified chat window

These modules log at `info` unless a row says otherwise:

- `features/unified/ui/unified-view.ts` (namespace `unified-view`)
- `app/turn/voice/unified-voice.ts` (namespace `unified-voice`)
- `features/unified/wire/wire-unified-close.ts` (namespace `wire-unified-close`)
- `features/unified/ui/sequence.ts` (namespace `sequence`)
- `io/window/openers/unified-window.ts` (namespace `unified-window`)
- `features/unified/wire/open-cast.ts` via `windows/unified-main.ts` (namespace `unified-main`)
- The Character tab's switch rows and Characters list (namespace `quick-controls`, in the settings window)
- The Character menu's Unified chat item (namespace `character-menu-ports`, in the pet window)

### Sending, speech and stop

| Namespace | Event | Fields | When |
|---|---|---|---|
| `unified-view` | `route` | `targets`, `mention`, `via` | The window sent a message. See the field notes below. |
| `unified-view` | `stop` | none | The user pressed stop: the window dropped its sends and lines and asked every pet window to stop. |
| `unified-voice` | `barge_in_all` | none | The user started speaking, with barge-in on, while the unified chat window shows: main told that window speech started. |
| `unified-voice` | `segment_to_unified` | none | Main sent a recognized segment to the unified chat window. |
| `sequence` | `sequence_timeout` | `preset` | A preset gave no done signal for the current send in 60 seconds, so the sequence moved on. |

Field notes for `route`:

- `targets` is how many presets the message goes to.
- `mention` is `character`, `everyone` or `none`.
- `via` is `text` or `voice`.

### Window lifecycle

| Namespace | Event | Fields | When |
|---|---|---|---|
| `unified-window` | `unified_window_create_error` | `error` | The window could not be created (`error` level). |
| `unified-window` | `unified_window_open_failed` | `error` | Showing or creating the window threw (`warn` level). |
| `unified-window` | `unified_window_close_failed` | `error` | Destroying the window threw (`warn` level). |
| `unified-main` | `unified_persona_load_failed` | `error` | Loading the bundled persona config failed (`warn` level), so unnamed default keeps its raw fallback until named. |

### Switches and characters

| Namespace | Event | Fields | When |
|---|---|---|---|
| `quick-controls`, `character-menu-ports` | `unified_chat_toggle` | `enabled` | The user flipped the Unified chat switch or menu item. |
| `character-menu-ports`, `bootstrap` | `rest_set` | `choice`, `via` | The user started a Rest choice or ended Rest (`choice` is `end`) from the Character menu's Rest list (`via` is `character_menu`), the tray's Rest item (`via` is `tray`), the button at a break's end (`via` is `next_block`) or the Things to do list (`via` is `things_to_do`). |
| `bootstrap` | `things_request_dropped` | `reason` | A Things to do request pick arrived while a turn ran and was dropped (`reason` is `busy`). |
| `quick-controls` | `bubble_display_change` | `mode` | The user picked a Bubble display mode (`recede`, `keep` or `voice_only`) in the **Bubble** row on the Movement tab. |
| `wire-unified-close` | `unified_chat_toggle` | `enabled`, `via` | The unified chat window closed itself (its ×) and turned the switch off; `enabled` is `false`, `via` is `close`. |
| `quick-controls` | `character_desktop_toggle` | `preset`, `on` | A flip of a character's On the desktop switch took effect; `on` is the new state. |

A `character_desktop_toggle` turn-on that the open-preset cap refused logs nothing.

### Photos

| Namespace | Event | Fields | When |
|---|---|---|---|
| `quick-controls` | `photo_crop_saved` | `preset` | The photo dialog's Use photo stored the preset's crop. |
| `quick-controls` | `photo_default_framed` | `preset` | A picked photo's default framing is stored once its size is measured. |

### Voice tuning

| Namespace | Event | Fields | When |
|---|---|---|---|
| `quick-controls` | `tts_param_change` | `provider`, `param`, `value` | A Voice tuning row's value was committed: a slider released, or the Steps field committed. |
| `quick-controls` | `tts_params_reset` | `provider` | Reset to default cleared the active provider's stored tuning values. |

## Companion column windows

`io/window/geometry/companion-column.ts` (namespace `companion-column`) logs at `warn`. `window` is `message` or `unified`.

| Namespace | Event | Fields | When |
|---|---|---|---|
| `companion-column` | `focus_failed` | `window`, `error` | Taking OS focus threw. |
| `companion-column` | `drag_failed` | `window`, `error` | Starting the OS drag threw. |
| `companion-column` | `resize_failed` | `window`, `error` | Setting the window's height to its column threw. |

## Character menu

The pet window runs `features/character-menu/wire/character-menu-ports.ts` (namespace `character-menu-ports`), which writes the stores the menu's items act on, `features/character-menu/wire/pet-menu-opener.ts` (namespace `pet-menu-opener`), which asks the menu window to open and holds her meanwhile, and `features/character-menu/wire/wire-character-menu.ts` (namespace `wire-character-menu`), which opens the menu on a right-click.

The Character menu window runs `features/character-menu/wire/wire-character-menu-window.ts` (namespace `wire-character-menu-window`), `features/character-menu/wire/menu-window-session.ts` (namespace `menu-window-session`), `features/character-menu/ui/character-menu.ts` (namespace `character-menu`) and its entry `windows/character-menu-main.ts` (namespace `character-menu-main`). `io/window/openers/character-menu-window.ts` (namespace `character-menu-window`) creates that window from main. All of them log at `info` unless a row says otherwise.

### Menu actions

| Namespace | Event | Fields | When |
|---|---|---|---|
| `character-menu-ports` | `select_failed` | `error` | Applying a Body or Voice choice threw (`warn` level). |
| `character-menu-ports` | `session_reset` | none | Reset chat started a new session. |

The Rest list and Unified chat items log `rest_set` and `unified_chat_toggle` under `character-menu-ports`; "Switches and characters" lists them.

### Opening and closing

| Namespace | Event | Fields | When |
|---|---|---|---|
| `wire-character-menu` | `open_failed` | `error` | Opening the menu threw, she is released and the menu stays closed (`warn` level). |
| `pet-menu-opener` | `menu_open_timeout` | `id` | No shown report came within 2 s of an open; she is released (`warn` level). |
| `pet-menu-opener` | `abort_travel_failed` | `error` | Waiting for a cancelled travel to unpark threw (`warn` level). |
| `pet-menu-opener` | `action_failed` | `action`, `error` | A pick threw on her ports (`warn` level). |
| `pet-menu-opener` | `focus_failed` | `error` | Taking OS focus back after a close the user made threw (`warn` level). |
| `menu-window-session` | `open_failed` | `error` | Placing and showing the menu in its window threw; the window is hidden and reports the menu closed (`warn` level). |
| `menu-window-session` | `menu_placed` | `id`, `frame`, `workArea`, `rect`, `actual` | The menu window was placed for an open: the pet frame and work area it planned from, the planned rect, and its frame read back after it showed. |
| `menu-window-session` | `menu_misplaced` | `id`, `frame`, `workArea`, `rect`, `actual` | As `menu_placed`, when the frame read back is missing (`actual` null) or differs from the planned rect by more than 1 point; a close or a new open right after the show can make it read a later frame (`warn` level). |
| `character-menu` | `restore_failed` | `error` | Hiding the menu window on close threw; the menu still closes and a closing pick still runs (`warn` level). |

### Window

| Namespace | Event | Fields | When |
|---|---|---|---|
| `character-menu-window` | `character_menu_window_create_error` | `error` | The window reported a creation error event (`error` level). |
| `character-menu-main` | `boot_failed` | `error` | The Character menu window's entry failed to boot (`error` level). |
| `bootstrap` | `character_menu_window_failed` | `error` | Creating the Character menu window at main's boot threw (`error` level). |
| `wire-character-menu-window` | `boot_hide_failed` | `error` | Hiding the window at its boot threw (`warn` level). |

## Threads window

`io/window/openers/threads-window.ts` (namespace `threads-window`, in main's pet window) creates the Threads window through `ready-window`. `io/threads/threads-client.ts` runs in both windows and reads its snapshots through `io/snapshot-feed/`, which logs as namespace `snapshot-feed`.

The rest runs in the Threads window. `windows/threads-main.ts` boots it, `features/threads/wire/window/wire-threads-window.ts` wires it, `features/threads/wire/window/threads-presence.ts` opens and closes it, and `features/threads/wire/window/threads-placement.ts` places and drags it and saves its frame.

| Namespace | Event | Fields | When |
|---|---|---|---|
| `threads-window` | `threads_window_create_error` | `error` | The Threads window could not be created (`error` level). |
| `threads-window` | `threads_window_open_failed` | `error` | Reading the chip's screen position threw; the chip leaves its open state unless the window is open (`error` level). |
| `threads-window` | `threads_pet_anchor_failed` | `error` | Reading main's body box for a Threads open threw; Threads opens without it and falls back to main's outer frame (`warn` level). |
| `beside-pet` | `footprint_read_failed` | `error` | Reading the character's footprint for companion placement threw; falls back to her outer window frame (`warn` level). |
| `ready-window` | `window_destroy_timeout` | `label` | A leftover Threads window did not report destroyed within 500ms; the new one is created anyway (`warn` level). |
| `ready-window` | `window_open_failed` | `label`, `error` | Creating or reusing the Threads window threw (`error` level). |
| `snapshot-feed` | `snapshot.invoke_failed` | `command`, `error` | `threads_snapshot` rejected (`warn` level). |
| `snapshot-feed` | `snapshot.listen_failed` | `event`, `error` | Listening to `threads-snapshot` failed; the snapshot is still read once (`warn` level). |
| `threads-main` | `boot_failed` | `error` | The window's boot threw (`error` level). |
| `wire-threads-window` | `threads_boot_hide_failed` | `error` | Hiding the window at boot threw; the ready report still goes out (`warn` level). |
| `wire-threads-window` | `thread_read_failed` | `error` | `thread_read` rejected, e.g. the Thread expired before the click reached the store; the Thread keeps waiting (`warn` level). |
| `threads-presence` | `threads_open_failed` | `error` | Placing, showing or growing the window threw; it hides and main's chip leaves its open state (`error` level). |
| `threads-presence` | `threads_focus_failed` | `error` | Bringing the shown window forward on a second open threw (`warn` level). |
| `threads-presence` | `threads_hide_failed` | `error` | Hiding the window threw (`warn` level). |
| `threads-presence` | `threads_raise_failed` | `error` | Ordering the shown window front without focus threw (`warn` level). |
| `serial-queue` | `serial_queue_step_failed` | `error` | A window open or close step rejected; the next step still runs (`warn` level). |
| `threads-placement` | `threads_drag_failed` | `error` | The `drag_window` command for a head drag failed (`warn` level). |
| `threads-placement` | `threads_move_listen_failed` | `error` | Listening to the window's moves failed; a move is not saved (`warn` level). |
| `threads-placement` | `threads_move_save_failed` | `error` | Reading the window's position after a move threw; the move is not saved (`warn` level). |
| `threads-resize` | `threads_resize_failed` | `error` | Reading the window's frame or applying a resize step threw; the resize saves only what was applied (`warn` level). |

## Thread reaction events

`features/threads/ambient/thread-reaction.ts` (namespace `thread-reaction`, in main's pet window) logs each step of a Thread reaction at `debug` and its failures at `warn`. Every step line carries `cause` — `tap`, `count` or `wait` — and `window`, which is `closed`, `covered` or `open`; a wait also carries `threadId`.

| Namespace | Event | Fields | When |
|---|---|---|---|
| `thread-reaction` | `reaction_start` | `cause`, `threadId?`, `window` | A reaction starts (`debug` level). |
| `thread-reaction` | `reaction_line` | `cause`, `threadId?`, `window` | A filler line starts (`debug` level). |
| `thread-reaction` | `reaction_present` | `cause`, `threadId?`, `window` | The window is asked to open or rise without focus (`debug` level). |
| `thread-reaction` | `reaction_sit` | `cause`, `threadId?`, `window` | The sit command is sent (`debug` level). |
| `thread-reaction` | `reaction_expression` | `cause`, `threadId?`, `window` | The `curious` expression is set (`debug` level). |
| `thread-reaction` | `reaction_sit.failed` | `cause`, `threadId?`, `window`, `result` | The sit command did not return ok, and the reaction is dropped (`warn` level). |
| `thread-reaction` | `reaction_tap.unlisted` | `cause` | The Threads window never got listed under a tap; the tap is dropped after ten tries (`debug` level). |
| `thread-reaction` | `reaction_failed` | `cause`, `threadId?`, `error` | A reaction threw (`warn` level). |

## Local access

`src/io/chat/conversation/reset-conversation.ts` logs on Start fresh with the namespace of its caller, and the Rust store logs under no namespace.

| Namespace | Event | Fields | When |
|---|---|---|---|
| `character-menu-ports`, `quick-controls` | `local_access_clear_failed` | `error` | Clearing the preset's folder access on Start fresh rejected; the new session still opens (`warn` level). |
| Rust `local_access/mod.rs` | `local_access_snapshot_emit_failed` | `error` | Emitting the `local-access-snapshot` event failed (`warn` level). |

## Settings visit

`features/settings-visit/ambient/settings-visit.ts` (namespace `settings-visit`) and `app/stage/wire-settings-visit.ts` (namespace `wire-settings-visit`) log in each pet window. `io/window/geometry/stage-spot.ts` (namespace `stage-spot`) logs in each settings window. `src-tauri/src/window_dock.rs` logs the native link, with no namespace.

| Namespace | Event | Fields | When |
|---|---|---|---|
| `settings-visit` | `settings_visit_docked` | `native`, `stageSpot`, `feet`, `frame` | She docked on the stage; `native` is whether the shell linked her as a child window, `feet` her feet's y in her window, `frame` her window's frame in screen points (`info` level). |
| `settings-visit` | `settings_visit_move` | `mode`, `from`, `to`, `ms`, `wallMs?`, `frames?` | A move onto the stage or home ended. `mode` is `carry`, `vanish` (across monitors or over `stage.carry_full_pt`) or `fade` (reduced motion). A carry's `ms` is the curve's time and `wallMs` the time it took, longer while the renderer was paused; a vanish or fade's `ms` is the time it took (`info` level). |
| `settings-visit` | `settings_visit_placed` | `stageSpot`, `frame`, `px?` | A new stage spot moved her; `frame` is her window's frame in screen points, and `px` marks a write in the settings window's physical px (`info` level). |
| `settings-visit` | `settings_visit_stayed` | none | A drag or an agent command ran when the settings window showed, so she stays for that session (`info` level). |
| `settings-visit` | `settings_visit_taken` | none | A drag or an agent move took her off the stage or her carry (`info` level). |
| `settings-visit` | `settings_visit_home` | none | She arrived home after the window minimised or closed (`info` level). |
| `settings-visit` | `settings_visit_home_gone` | `spot` | No monitor holds her spot any more, so she goes to the nearest floor (`info` level). |
| `settings-visit` | `dock_attach_failed` | `error` | `window_dock_attach` rejected; she follows the stage spot herself and stays above other windows (`warn` level). |
| `settings-visit` | `dock_detach_failed` | `error` | `window_dock_detach` rejected (`warn` level). |
| `settings-visit` | `settings_visit_move_failed` | `error` | A carry step's move threw (`warn` level). |
| `settings-visit` | `settings_visit_place_failed` | `error` | Placing her on a new stage spot threw (`warn` level). |
| `settings-visit` | `settings_visit_store_failed` | `error` | Session storage refused her home or opt-out, so a reload forgets it (`warn` level). |
| `wire-settings-visit` | `settings_visit_failed` | `error` | A start or a trip home threw; she stays where she is and the next stage spot starts afresh (`warn` level). |
| `stage-spot` | `stage_spot_read_failed` | `error` | Reading the window's position, scale or minimised state threw; no spot is sent (`warn` level). |
| `stage-spot` | `stage_spot_listen_failed` | `error` | Listening to the window's moves or resizes failed (`warn` level). |
| Rust `window_dock.rs` | `window_dock_detach_failed` | `window`, `error` | Unlinking the pet window `window` when its settings window closes or miniaturizes failed (`warn` level). |
| Rust `window_dock.rs` | `settings_stage_ended_emit_failed` | `window`, `error` | Telling the pet windows that the settings window `window` closed or miniaturized failed (`warn` level). |
| Rust `window_dock.rs` | `window_dock_hide_unlink_failed` | `window`, `error` | Unlinking a docked window before the tray hides it failed (`warn` level). |
| Rust `window_dock.rs` | `window_dock_show_relink_failed` | `window`, `error` | Linking a docked window again after the tray shows it failed (`warn` level). |
| Rust `every_space.rs` | `every_space_failed` | `label`, `error` | Letting her floating window `label` join every macOS Space failed; it stays on the Space it opened on (`warn` level). |

## Render-failure fallback

`src/ui/react-root/render-boundary.tsx` (namespace `render-boundary`) logs in whichever window mounts a React root at `error`.

| Namespace | Event | Fields | When |
|---|---|---|---|
| `render-boundary` | `render_failed` | `root`, `error`, `componentStack` | A React root or a settings tab caught a render error. `root` is `settings-panel` or `settings-page:<id>`, `settings-stage`, `threads`, `devtools`, `character-menu`, `text-input`, `command-list`, `command-reply`, `mention-list`, `status-label`, `signal-chips`, `delegation-chip`, `ask-chip`, `speech-bubble`, `backlog`, `quote-slot`, `reasoning-disclosure`, `message-plate`, `cast-chips`, `chip-fold`, `threads-chip` or `boot-error`; `error` is its text; `componentStack` is React's component stack. |

## Do-not-disturb and tray menu

`app/dnd/wire-tray-dnd.ts` and `app/tray/wire-tray-labels.ts` log through the `bootstrap` namespace, in main's pet window. `src-tauri/src/tray.rs` logs the tray check's clicks. Rust events carry no namespace.

| Namespace | Event | Fields | When |
|---|---|---|---|
| `bootstrap` | `tray_dnd_set_failed` | `on`, `error` | `set_tray_dnd` rejected, so the tray check may not match the store (`warn` level). |
| `bootstrap` | `tray_dnd_listen_failed` | `error` | Listening to `tray-dnd` failed, so a tray click does not reach the store (`warn` level). |
| `bootstrap` | `tray_labels_set_failed` | `error` | `set_tray_labels` rejected, so the tray menu keeps its earlier language (`warn` level). |
| Rust `tray.rs` | `tray_dnd_state_missing` | none | The tray's check item is not in managed state, so the click does nothing (`warn` level). |
| Rust `tray.rs` | `tray_dnd_read_failed` | `error` | Reading the check's state after a click failed, so the click does nothing (`warn` level). |
| Rust `tray.rs` | `tray_dnd_emit_failed` | `enabled`, `error` | Sending `tray-dnd` to the main window failed, so the check goes back (`warn` level). |
| Rust `tray.rs` | `tray_dnd_revert_failed` | `error` | Putting the check back threw after a missing main window or a failed emit (`warn` level). |

## Artifact offers

`features/artifacts/wire/offer/artifact-offer.ts` logs through the `wire-artifact-window` logger that `features/artifacts/wire/window/wire-artifact-window.ts` hands it at boot. Titles and content are never logged.

| Namespace | Event | Fields | When |
|---|---|---|---|
| `wire-artifact-window` | `artifact_offered` | `id`, `turn_id` | `show_artifact` with `open: false` was accepted and the sheet is held for the break. |
| `wire-artifact-window` | `artifact_offer_opened` | `id`, `via` | The offered sheet opened: `via` is `button` for Show it or `turn` for a later `show_artifact` call that names the id. |
| `wire-artifact-window` | `artifact_offer_expired` | `id` | The 60 s of the two actions ran out; the buttons left and the sheet stays held. |
| `wire-artifact-window` | `artifact_offer_dropped` | `id`, `reason` | The held sheet went without opening: `not_now`, `interrupted`, `break_stopped` or `reset`. |
| `wire-artifact-window` | `artifact_offer_open_failed` | `id`, `error` | Opening the offered sheet failed (`warn` level). |

## TypeScript usage

```ts
import { createLogger } from "../logger";
const log = createLogger("motion-controller");

log.info("state_change", { from, to });
log.error("start_motion", { id, error: String(err) });
log.warn("mouth_expression_missing", { key });
```

The second argument is a plain object of named fields, so do not interpolate values into the message string.

## Rust usage

The `log` crate is format-string based (no kv feature enabled), so the message leads with the `snake_case` event name. Context follows as `field=value` pairs in the format string.

```rust
log::warn!("start_dragging_failed error={e}");
log::error!("screen_capture_failed monitor={index} error={e}");
```

Level semantics are identical to TypeScript.

::: tip
The Rust logger has no kv feature. Pass context as `field=value` pairs inside the format string.
:::

## `console.*` gate

Raw `console.*` is forbidden in `src/`. A Biome `noConsole` lint rule enforces it, with exemptions for `src/logger.ts`, `scripts/**`, and `src/**/*.live.test.ts`.

The `lint` CI job (`pnpm lint`) fails any other violation.
