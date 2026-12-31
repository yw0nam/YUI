# YUI — Project Structure & Stack

## Stack

| Layer | Technology | Version |
|---|---|---|
| Shell / OS | Tauri v2 (Rust) | tauri 2.13.x |
| Build / dev server | Vite | 8.x (dev port `YUI_DEV_PORT`, default **1420**; auto-port launchers pick a free port per worktree) |
| Language | TypeScript | 7.x runs `tsc` (bundler mode, `noEmit`); scripts import the 6.x compiler API through `@typescript/typescript6` |
| Render | three.js | 0.180.x |
| Window UI | React 19 with `@vitejs/plugin-react` (Fast Refresh); the settings, Threads, Developer Tools and Character menu windows, and the input box, its `/` and `@` lists, the Command reply and the speech bubble's shell, quote, reasoning and backlog in the pet, message and unified windows, the name plate in the message and unified windows, the unified chat window's cast chips, and the status label, signal chips, delegation chip, Ask chip, chip column's fold button, Threads chip and boot-failure card in the pet window; other surfaces are imperative DOM | 19.3.x |
| VRM / motion | `@pixiv/three-vrm`, `@pixiv/three-vrm-animation` | 3.5.x |
| Voice | `@ricky0123/vad-web` (Silero+ONNX) | 0.0.x |

## Directory Map

A source file's description is its first-line comment.

```
YUI/                                 # The repository: the app, the Rust shell, the plugins, the integrations, and the docs
  biome.json                         # Format and lint config (curated rule set)
  scripts/                           # Summarised: dev launchers (dev-port.mjs, tauri-dev.mjs for tauri:dev, dev-auto.mjs) and their shared package-manager.mjs helper, release.sh, worktree-setup.sh, pkg-run.sh (runs a command in a package with its own lockfile under the Node its .nvmrc names), rust-lines.sh (code and test line counts of a Rust file), architecture-map-base.mjs (writes the map of origin/main beside the data file for the viewer's Compare view), and ci/ (shared CI gates, concept rules, and validation scripts)
  configs/                           # Runtime-loaded config (no hardcoding)
    endpoints.json                   # Chat, STT, and TTS configuration, including per-language default voices and TTS concurrency. The shipped file leaves service URLs and the speaker unset.
    emotion_registry.json            # emotion id -> candidate key maps and optional variants
    motions.json                     # Motion registry
    avatar.json                      # VRM avatar config
    filler.json                      # Backed-off filler schedule + the emotion of each kind of line + first/sleep_talk/wake_light/wake_deep/repeat/long_wait/tool/timeout/unreachable/threads_open/threads_raise/ask_allow/ask_choose/ask_allow_interject/ask_choose_interject/resume/quit_confirm phrase pools
    guardrails.json                  # Dispatcher debounce and hourly caps + attachment caps (max_count, max_image_bytes)
    hotkeys.json                     # Global summon accelerator (empty = disabled)
    screen.json                      # Frontmost-transition detector thresholds (dwell/settle/session/gap/quiet)
    persona.json                     # Default card per UI language (en/ja/ko), the framing sentence, and the {{user}} fallback word
  public/motions/                    # VRMA motion assets
  src/                               # The client source, in import order: contract, tauri-env, logger, config, renderer, settings, io, dispatcher, ambient, ui, features, app, and windows
    app/                             # Composes the pet window from the layers below
      card-io/                       # The card's file steps bound to a preset registry
      turn/                          # The path of a turn: sources, voice, and WebSocket
        vocabulary/                  # The express vocabulary every consumer declares
        websocket/                   # WebSocket client wiring and its stores
        voice/                       # Voice input and speech playback wiring
      stage/                         # What is bound to the pet window's stage and overlay
      dev/                           # DEV-only console handles
      cross-window/                  # State the windows share
      dnd/                           # Do-not-disturb wiring: the root marker that holds the urgent chip's pulse, and the tray's Rest check
      tray/                          # System tray menu label sync with the active UI language
      controls/                      # The pet window's status label, Threads chip, chip column, shortcuts, Character menu, help guide, the asks of its popped-out surfaces and of Developer Tools, and what main alone owns: the unified window, the tray and the presentation hold
      settings/                      # Selections and conversation state applied to the running app
      pet-windows/                   # Windows bound to one preset: the shared open list, their lifecycle, and the windows each one opens
      message/                       # The message window's wiring, the character's name both windows' plates and backlogs show, and when the pet window's plate shows
      settings-window/               # The settings window's wiring
    windows/                         # One HTML page and its entry file per window; Vite serves the folder as its root, so a page's URL is its bare name
    contract/                        # TS contract types — the wire schema source of truth
      builtin-client-tools.json      # Built-in client tool names; the MCP host's name conflict rule reads them and a Vitest test checks them against the tool registry
      websocket-frames.json          # One canonical example of each WebSocket frame the backend plugins exchange, and the shared voice schema examples the client and both plugins validate against; the OpenClaw channel plugin's and the Hermes plugin's tests read it
    config/                          # Config load, validate, reactive store, hot-reload, and the runtime URL resolver
      validators/                    # The bundled configs' validators: the avatar sections, the persona card, and the other config files' shapes
        avatar/                      # Validates avatar.json, one file per section
        persona/                     # The card type, the V1/V2/V3 card reader, the V2 export envelope, and the persona.json validation
    renderer/                        # three.js + VRM rendering
      camera/                        # Camera framing, zoom, and orbit state
      geometry/                      # Silhouette hit-testing and read-only model probes
        hit/                         # Alpha-silhouette hit-testing, stage coordinates, and tap regions
        probe/                       # Read-only model probes, anchor projection, and perch math
      motion/                        # Clip scheduling, variant swaps, and clip processing
        clip/                        # Clip cache, mirroring, and root-motion processing
        playback/                    # Motion scheduling, variant swaps, and mixer playback
        yaw/                         # Root-yaw easing math and its per-frame apply
        ik/                          # Inverse kinematics: her arms, and her grip on the bottom edge in the Entrance
        grounding/                   # Grounding: the per-frame floor height, the sole points, and the sole offset
        bone-offsets/                # Bone offsets: rotations layered on what the motion wrote for one frame, then taken off again
      expression/                    # Emotion, face-blink lids, mouth, and attention-gaze apply layers over the face
        gaze/                        # Gaze arbitrator: cursor-gaze and attention math, eye-saccade math, and the three.js apply layer
      tool-panels/                   # 3D tool-panel ring, canvas art, clip sequence, hand-arm IK offsets, and VrmParticipant
      reaction-marks/                # Camera-facing canvas Reaction marks (10 symbols), anchor/flip placement, and source arbitration
      held-pill/                     # 3D held Quit pill mesh, canvas art, clip beats, and VrmParticipant
      held-notepad/                  # The Notepad she holds in both hands: canvas art, raise/hold/lower clips, fade, and VrmParticipant
      armchair/                      # The Focus armchair: its model and fade, the chair clip sequence, marks, armrest IK, and VrmParticipant
      mouth-tape/                    # The Mouth tape on her head bone: her mouth found from the aa morph, canvas art, fade, and VrmParticipant
      portrait/                      # The 128 px PNG portrait of her head drawn from the loaded model
    dispatcher/                      # Event bus + classify, guardrail, route
      core/                          # The dispatcher's shared machinery: the event bus, classification, admission, guardrails, the proactive pacer, the turn gate, and the waiting list
      tier1/                         # Tier 1: the local control directives and their rendering, with no backend involved
      turn/                          # The turn's shared state: identity, output, the quoted trigger, websocket-stop, and the render of a finished turn
      backend/                       # The backend side of a turn: the caller, the stream attempt, the client context, and how the reply settles and records
      sources/                       # The firing sources: typed and spoken user input, the shared os_idle_tick subscription, and each surface's self-started candidates
        gesture/                     # Tap, drag-hold, and window-drop firing sources
          window-drop/               # Drag-release perch settle, armed-perch poll, and placement
    ambient/                         # Backend-independent local liveliness and movement
      liveliness/                    # Tier 1 idle-life engine and its cue math; switches the eye saccades
      availability/                  # The readiness meanings a staging reads before it starts
      locomotion/                    # Movement loops: stroll, perch, climb, jump, fall, and sit transitions
        walk/                        # Floor stroll
        perch/                       # Window-top perch and jump
        climb/                       # Window and screen-edge climb
        fall/                        # Fall to the surface below
        travel/                      # Travel frame shared by the stroll, fall, and climb
        hold/                        # Who holds her still
        drag/                        # The user's drag of her window: grabbed until let go, unsettled until the drop rests
    settings/                        # Persisted user settings, one store per setting, grouped by the part of the app they configure
      appearance/                    # The window theme
      backend/                       # What the backend connection uses
      cues/                          # Proactive and schedule cue lists
      noticing/                      # Noticing under yui.noticing: the switch, the decision providers with their names and links, their keys, the decision model's last answer, and each character's speaking reasons
      active-hours/                  # Each character's active-hours spans and the card's spans they fall back to
      rest/                          # The Rest record under yui.dnd: a choice and its end, the choices offered at a time, and the state every surface reads
      capture/                       # Screen watching and screenshots
      presence/                      # The user's last presence
      playful/                       # Excluded apps: the device-wide list under yui.excluded-apps that holds playful reactions while one of its apps is frontmost, capped at 64
      agent-access/                  # The settings a backend agent may read and change through yui_run, and the tier each row takes
      avatar/                        # Camera, motion, lip-sync, and the Dominant hand
      voice/                         # Filler speech and voice activity detection
        output/                      # Whether her voice is on: the voice switch, and a Focus that holds it off
        tts-params/                  # Each character's TTS parameter values, by provider
      preset/                        # Presets: keys, active preset, registry, card rename sync, and bound windows
      relations/                     # Each preset's relation toward the user and the other presets
      mood/                          # Each preset's lasting Mood under yui.<id>.mood: its read-time decay, the Mood switch, the switch-aware reader, and the stage foot's reader
      letters/                       # Each preset's letters under yui.<id>.letters: open and past letters, and the rules on writing, reading, closing and throwing them away
      together/                      # Each preset's first meeting under yui.<id>.together, and the day count from it
      unified/                       # The unified chat window's switch and position
      identity/                      # Who the user is to the character
      threads/                       # The Threads window's own state
      panels/                        # Panel and window state
    io/                              # I/O layer: chat, voice, window and OS seams
      chat/                            # The chat I/O: the transports, client tools, vocabulary, card, conversation state, records, and the last emotion
        stream/                        # Streaming model calls and the silence filter
          tool-results/                # Tool results encoded for Chat Completions
        websocket/                     # The WebSocket transport's turn and reply client
          tool-results/                # Tool results encoded for WebSocket frames
        tools/                         # Declared client tools and the yui API namespaces a window has
          run/                         # yui_run: a backend script in a QuickJS sandbox over the yui API, with the activity search namespace
        vocabulary/                    # The emotion and motion ids, and the voice schema, the agent may cue with
        card/                          # The card a preset sends: resolution, assembly with macros, and the greeting pick
        conversation/                  # Transcript, context, and session state for conversation continuation
          overheard/                   # What this window has heard of the other open presets
        record/                        # The turn-record JSONL log
      http/                            # The shared HTTP helpers: the environment's fetch, the no-redirect request init, the request deadline, the model list read, and the server check
      activity/                        # The activity record's commands for the webview: its status, configure, recent, similar, search and deleting from a time on or everything
      decision/                        # The decision model client: yes-or-no noul questions to Google or Alibaba Cloud, its typed failure, and the Alibaba address rule
      threads/                         # The Thread store's client
      presence/                        # The user's presence for main's pet window
      mcp-host/                        # The MCP host client, enabled plugin summaries and skills, and the built-in add-plugin skill's name and description (builtin-skill.ts)
      terminal/                        # The webview side of the terminals: the snapshot and command client, the clipboard, and the tray's terminal-open event
      voice/                           # The voice I/O: STT through VAD, TTS synthesis and playback, fillers, the speaker catalogue, and the mic's status seams
        filler/                        # TTFT filler phrases spoken while a turn is thinking
        tts/                           # Speech synthesis, in-order playback, and the spoken-text filters
        tts-providers/                 # One adapter per TTS provider: speech request, parameters, voice schema, voices, health, name and defaults
        voices/                        # The speaker catalogue: selection, the voices API, voice import, and the server-derived voice schema store (voice-schema-store.ts)
      stage/                           # What every stage surface shares for pointer gestures
      window/                          # The window and OS seams: capture, geometry, openers, tray label updates, the pet window's gestures, and the shared window helpers
        capture/                       # Screen enumeration and screenshot capture, and the Screen Recording and Accessibility settings openers
        file-drop/                     # A file drag over this window, from the native drag-drop events
        geometry/                      # Screen points, the Tauri geometry adapter, and the monitor and floor math the window movers share
        openers/                       # Openers and placement of the message, settings, devtools, and pet windows, the first two bound to a pet window's preset; create-app-window.ts creates each one through the shell's label policy
        window-move-permission.ts      # macOS Accessibility for pushing other apps' windows: the permission read and its prompt
        pet/                           # The pet window's own gestures, hit-test, gaze cursor, and peek
          gesture/                     # The three pointer-gesture detectors the stage wires
      bridge/                          # The cross-window bridges: settings, message, delegations, reasoning, WebSocket state, and the inbox seam
        core/                          # The cross-window bus every bridge here is built on
        message/                       # The pet ↔ message window bus and its remote half
        delegations/                   # The backend's background-work list, live and persisted
        reasoning/                     # The backend's reasoning text as written and as mirrored
        websocket/                     # WebSocket client state mirrored to windows that do not own it
        inbox/                         # The Tauri inbox seam, the channels read through it, and the preset ids the shell routes by
      assets/                          # The user assets: VRM and voice imports, VRM and speaker selection, the card's file steps, and the preset file
        card/                          # The card's file steps: import, export, and the thumbnail URL
        preset-file/                   # The preset file (.yui) and PNG card export steps
      guide/                           # The bundled guide docs handed to the backend on an Ask press
      image/                           # The bitmap → JPEG data URL encode the image paths share
      locks/                           # The exclusive Web Lock a window holds across windows
      snapshot-feed/                   # The webview side of a Rust store's snapshots: the highest revision across its event and command
    ui/                              # Floating surfaces, panels, and indicators
      surfaces/                      # Speech-bubble and text-input host surface
      input/                         # Text entry and its supporting transforms; the input box renders with React
      commands/                      # The slash-command layer: the input interception, the command listbox, the reply card (both rendered with React), and its drag and resize helpers
      message/                       # The bubble and the name plate riding its box in both modes; the shell, quote, reasoning and plate render with React
      signals/                       # The source line of a signal group, shared by the bubble, the signal details sheet and History
      chips/                         # Status label and delegation chip beside the avatar and on the message-window plate; both render with React
        floating-chip/               # The one 28px pill that floats over the desktop, and the round button's plate
      notices/                       # One-off and error notices
      avatar/                        # A preset's face: its photo on its crop, else her portrait, else a hued dot
      cloud/                         # The cloud outline behind a floating surface: the puffed path, its Plate fill, Cloud line and tail puffs
      countdown/                     # The seconds-left hook and the m:ss form of a deadline
      ime/                           # Whether a key event comes during IME composition
      markdown/                      # The Markdown renderer and sanitizer, and an entry's text as Markdown nodes with absolute https images only
      relation-icon/                # The heart-count icon of an Attitude, in the settings window's relation lines and the Character menu's name plate
      use-snapshot/                  # React hooks for sources that return a fresh object each read
      use-prepended/                 # The React hook that keeps a vanilla element first inside a rendered host
      glyph/                         # The plain line glyphs of a control's operations: one as JSX, their markup and paths
        icon/                        # The sticker icons: the typed art, and one icon as JSX or as markup
      controls/                      # Shared React controls, with the text and icon Button; the slider, the checkbox, the number field, the segment, the select, the tabs, the tooltip and the toggletip build on Base UI
        answer-area/                 # The answer area's stylesheet, for the Ask card and the Terminal request card
        confirm-row/                 # The inline question with Cancel and its action
        toggletip/                   # The Toggletip: a "?" button and its text
        trouble-line/                # The TroubleLine: one line of what is wrong, its fix as a link, and a Toggletip with what still works
        disclosure-row/              # The DisclosureRow: a settings row that opens its fields in place
        caution-row/                 # The CautionRow: a folded warning
        card-window/                 # Shared opaque Cloud-puff card chrome, tinted head, standing icon, meta line and pager for the Ask and Letters windows
        tooltip/                     # The Tooltip
        tabs/                        # The Tabs control and the rail tab stylesheet of the Devtools window
        slider/                      # The Slider
        number-field/                # The NumberField
        disclosure/                  # The Disclosure, and the chevron of every <details> control
        checkbox/                    # The Checkbox
        switch/                      # The Switch
        select/                      # The Select
        segment/                     # The Segment
        check-line/                  # The checking, error and fade lines of a key or server check
        row/                         # The settings row and its stacked variant
        armed-remove/                # Shared two-step remove arm hook (4 s expiry, outside click, Escape)
        rename-input/                # Shared inline rename input with Enter/Escape/blur commit and optional error line
      ref-mount/                     # The host a React view gives a vanilla piece
      copy-text/                     # Copies text to the clipboard, and keeps the text the clipboard refused for the caller to draw
      react-root/                    # Mounts a React root inside one error boundary, one or more per window, the fallback a root with a title shows after a render error, and the draw store a facade renders its view from
      keyed-rows/                    # Keyed list rows
      listbox/                       # The shared combobox and listbox behaviour of a field: roles, one open owner, and the arrow and enter keys
      scroll-fade/                   # Marks an element whose content sits below its visible part so its bottom edge fades
      fade-out/                      # Settles an element once its fade-out ends, on the opacity transitionend or a fallback timer
      theme/                         # The window theme
      i18n/                          # Locale catalogs, and the Korean particle that follows a placeholder
    features/                        # Product features, one slice per feature: segments io, dispatcher, ambient, ui, wire, one index.ts and one <window>-window.ts per further window
      active-hours/                  # One pet window's active hours: the proactive gap and idle cue scale, what holds her turns: Rest and quiet spans, and the break after a Focus
        dispatcher/                  # The per-window active hours model the dispatcher reads
        wire/                        # Pushes the end of a Focus and of its break onto the bus, and shows the next-block buttons under her question
      addressed/                     # The character-addressed firing source and the speaking half
        dispatcher/                  # The addressed source and its producer
      ask/                           # The Ask window and the cards it shows: her Ask performance, the chip, the page, the card, the bridge, the request adapters and the wiring
        index.ts                     # The pet window's and app's entry: the bridge, the window controller, the performance, the request adapters and the pet-side wiring
        ask-window.ts                # The Ask window's entry: its page wiring
        io/                          # The Ask bridge, and the controller that creates, places and closes the window
          bridge/                    # The bus between a pet window and its Ask window: the cards out, the answers and height back
          window/                    # The window controller: creation, sizing, placement and teardown
        ambient/                     # Her Ask performance: the filler pauses, she points, says one line, and lets go
        ui/                          # The Ask card, the chip, the window page, and the request cards
          card/                      # The Ask card and its answer area
          chip/                      # The Ask chip above her pet window's input, rendered with React
          window/                    # The Ask window's page: the letter card's head, the pager, the scroll box and the height it reports
          plugin-request/            # The Plugin request card: an agent's add, update or remove, with a password field per secret
          settings-request/          # The Settings request card
          local-access-request/      # The local access request card: a folder's read or edit with Deny and Allow, or a command with Deny, Run once and the session allowance; a note
        wire/                        # The pet side of the Ask window and the request adapters
          requests/                  # The Ask queue, and the Settings and Plugin request adapters
          page/                      # The Ask window's page wiring: her face, the view linked to its owner pet window, the watch on its owner, theme and language
          window/                    # The pet side: the cards' queue to the chip and her Ask performance, and the window's placement
      artifacts/                     # The zero-privilege read-only Artifact window and show_artifact tool: placement, safe Markdown/code/HTML rendering, bridge, controller, reopen chip and page wiring
      letters/                       # Her letters: the Letters window's controller, bridge, page and sheet, the letter mark beside her, and the event of a thrown letter
      character-menu/                # The pill menu a right-click on her opens, drawn in the Character menu window, and the pet side that opens it
        index.ts                     # The pet window's and app's entry: the right-click's wiring and the ports for its picks
        character-menu-window.ts     # The Character menu window's entry: its open sessions, theme and language
        ui/                          # The pill menu's columns, More and the lists, Back, Reset chat and Turn off, a menu of rows another feature writes, its draw and React view, and how it closes
        wire/                        # The pet side: the right-click, its ports for the picks, the menu of rows it opens for another feature, the hold while it is open, and the window's sessions
      devtools/                      # Developer Tools window, one React root
        ui/                          # The window's tabs, wording overrides, and the motion preview that loads on first use
      entrance/                      # Launch entrance: holds competing loops, clips under the floor seam, climbs up from the bottom edge, and lands cleanly on the floor
        index.ts                     # The pet window's and app's entry: the entrance runner and the bottom-edge variant
        ambient/                     # Launch gating, holds/abort LIFO teardown, and the bottom-edge canvas/clip/pop sequence
      filler-preview/                # The settings Try line in her window: its voice and face, the waits before it, and one answer per Try
        index.ts                     # The slice entry: the Try controller and its bridge wiring
        ambient/                     # The Try controller: request, stop, dispose; reconnect and voice-switch waits; the silent face hold
        wire/                        # The bridge wiring: Try and Stop in, answers out, and end when Settings closes or the window tears down
      focus-chair/                   # The armchair scene of a Focus: when she sits, dozes, wakes and stands
        ambient/                     # The 250 ms rule over the Focus, her readiness and presses on her
        index.ts                     # The slice's entry: the rule app/ wires
      local-access/                  # Local files and commands behind Rust's session consent: the file, search and exec tools, the Ask request, and the files and commands row
        index.ts                     # The pet window's and app's entry: the client, the two tools, and the Ask queue port
        ask-window.ts                # The Ask window's entry: the Allow and Deny answer that goes straight to Rust
        settings-window.ts           # The settings window's entry: the snapshot client and the files and commands row
        io/                          # The webview side of the Rust store: the read, search, wait and cancel commands, the snapshot feed, and the two tools with their Ask request
        ui/                          # The settings window's view of the session
          permissions/               # The files and commands row in Settings › Connection: the session's folder and command rows, Take back and Take back all
          drop-cue/                  # The overlay over her while files are dragged onto the window
        wire/                        # The pet window's file drop, and Allow all commands with its end message
      playful/                       # Playful reactions: menu resistance, the Quit take, fourth-wall control reactions, the Mouth tape and the Notepad behind one etiquette and cooldown gate; the Quit take and the Mouth tape ask etiquette alone (no cooldown), and the pet window wires them
        dispatcher/                  # The playful gate, the resisted reaction, the control-reaction observer that pushes ui_control_changed, the Mouth tape's rule and the Notepad's rule
        ambient/                     # The Quit take and the Look-away: her side of each
          window-push/               # The window push: the Settings kick when it opens while she is angry, and the idle push or kick of YUI's windows or, when allowed, another app's window (foreign-window.ts, by pid and window number); its plan, reach, slide and clip chain
        wire/                        # The pet window's playful wiring: its gate, its store observers, the window push's idle tick and bus, and the menu picks it serves
        index.ts                     # The slice's entry: the gate, the reactions and the wiring that app/ and the windows import
      noticing/                      # Noticing: the gate that asks the decision model for a speaking reason
        dispatcher/                  # Whether noticing is active or takes over, its decision health, the moment detectors, the state sent with recent conversation, the news timing, the finished-turn notes and idle-cue asking, and the source that keeps ticks, slots and routing
        ui/                          # What the notebook and its menu tell: the trouble with its fix, the menu's rows, and the settings page they open
        wire/                        # The source's store, conversation and decision-client wiring, main's activity record configure, the notebook above her head with its menu's picks, the one-time question in the speech bubble, waiting Thread titles, her last assistant line and the decision fetch selection
      plugins/                       # yui.plugins: the enabled plugins' tools, their results and their argument checks; plugin-changes.ts holds add and remove for agent plugins
        io/                          # The yui.plugins namespace: the argument checks, the plugin tools' calls, and add and remove for agent plugins
      proactive/                     # The self-started firing sources the Talk first tab configures, driven by the OS idle tick
        dispatcher/                  # The idle-gap, schedule, milestone, and screen sources
      push-to-talk/                  # Hold-to-record global shortcut and its Settings › Voice shortcut row
        index.ts                     # The pet window's entry: push-to-talk recorder, refused store, shortcut wiring and settings sync
        settings-window.ts           # The settings window's entry: Push to talk shortcut row facade and mirrored refused store
        dispatcher/                  # Hold-to-record state machine: press, release, minimum hold and STT transcription callback
        io/                          # Refused shortcut store and cross-window mirror over the settings bridge
        ui/                          # Keyboard event to accelerator parser and the Settings › Voice shortcut row
        wire/                        # Global shortcut registration, refusal publishing and stored-setting apply
      start-at-login/                # The Settings › General Start at login row and the one-time question in the speech bubble
        index.ts                     # The pet window's entry: the login item port and the question
        settings-window.ts           # The settings window's entry: the login item port and the row
        io/                          # The system's login item over the shell commands, and the opener of the system's settings page
        ui/                          # The row and the state it reads on mount and window focus
        wire/                        # The one-time question and its answers
      things-to-do/                  # The Things to do list beside the text input, its one-time pointer line and message-window link
        index.ts                     # The character window's entry: the leading-button glyph, the list popover, the picks, the live availability and the pointer line
        message-window.ts            # The message window's entry: the leading button and the popover that sends picks back
        ui/                          # The list popover view, its items, glyphs and styles
        wire/                        # The picks, live availability, pointer line and message-window popover wiring
      quick-controls/                # The settings window's panel and the stage beside it
        index.ts                     # The character window's entry: the card's notice key and ports, and the agent-connected reader
        settings-window.ts           # The settings window's entry: the panel, the stage and the open-apps list
        ui/                          # The panel's shell parts and sections, and the stage column beside it
          asset-list/                  # The state and rules the VRM and speaker radiogroups share
          voice/                       # The Voice tab's voice rows, rendered with React
            output/                    # Her voice's switch row
            tuning/                    # The active provider's tuning rows
            speaker/                   # The speaker list
            filler/                    # The thinking filler row
            server/                    # The voice server row and Fish key step
          body/                        # The Character tab's rows about her body and her feelings
            vrm/                       # The Look row: the VRM radiogroup
            hand/                      # The Dominant hand row
            relations/                 # The feeling row: a slider per target
            viewpoint/                 # Camera view reset
          excluded-apps/               # The excluded apps list and its open-app quick picks, shared by the Let her act up row and the noticing row
          motion/                      # The Movement tab's sections, rendered with React
            bubble/                    # The bubble display row
            gain/                      # Mouth gain
            playful/                   # The Let her act up row, with the other-apps switch and its Accessibility line
          connection/                  # The character's connection: the one write of its type, address, model and key, the group on the Connection tab, and its fields in Advanced
            setup/                     # The connect card: the three choices and the picked one's path, or the connection in use
            agent/                     # An agent's path: a copied setup prompt and the key the card waits for the socket on
              socket/                  # The socket path
            quick-start/               # No agent yet: a server's address and key, read before anything is written
            connected/                 # The connection in use: its row, the release row, and what is next right after a connect
            chat/                      # The chat fields in Advanced, and the server's model list the connection's row and the model field read
          delegations/                 # The delegated list's sync, which lives with the panel and not with a page
          preset/                      # The character strip above the tabs, shown with two characters or more, and the Character tab's manage row
            photo-dialog/              # The photo dialog
          general/                     # The General tab's display and user groups, and its Developer Tools row
            help/                      # The Help row: one Ask button per bundled guide, and the first conversation's replay
            user-name/                 # The device-wide user name field
          history/                     # The character's conversations on the General tab: the past ones behind one row, and starting a new one
            session/                   # The running conversation's context readout and delegated work
          listening/                   # The Voice tab's listening rows, rendered with React
            silence/                   # The silence threshold row and slider
            readings/                  # The pronunciation list row: its count, textarea and skipped lines
            stt-server/                # The speech recognition server row
          perms/                       # What the user allows on the Connection tab: the two screen switches, the screen to send, and the files and commands row
            monitors/                  # The screen source list
          persona/                     # The rows of who she is
            active-hours/              # The Active hours editor
            card/                      # The preset's card: the name, personality, greetings, examples and file rows, and the drop cover
          plugins/                     # The plugins on the Connection tab: a row per installed plugin, and the row that adds one from the catalog
          proactive/                   # The Talk first tab's sections, rendered with React
            pace/                      # How often she speaks up, her day strip, and the day row with the span editor
            noticing/                  # Remembers what I'm doing: the setup, the switch, the AI and its key, what is wrong, the deletes and the statement
            reasons/                   # Why {name} speaks up: the edited character's speaking reasons
            advanced/                  # The wait, presence and hourly limits rows in Advanced
            screen/                    # Screen changes row
            threads/                   # Thread reactions row
            signals/                   # Signals from other programs row and its thread turns row
            workflows/                 # Workflows row and its list
            cue-list/                  # The cue lists and their source rows
          search/                      # Settings search over the mounted tab panels
          together/                    # The rows of every character
            characters/                # One row per character
            group-chat/                # The Group chat row: Unified chat and one voice at a time
            mood-relations/            # The Mood and relations row: the two switches
          sections/                    # The page sections the shell mounts, the rows and lines the connection, the Voice tab and other sections share, and the list helpers
            endpoint-fields/           # The endpoint field rows the chat, TTS and STT sections share
            server-line/               # The STT and TTS server lines
            status-line/               # The status line the chat, server and plugin lines share: its dot, text and action
            key-entry/                 # The pasted-key row and the key page link
            key-row/                   # One secret API key row
            confirm-box/               # The question before a delete, in the row that asked it
            number-row/                # One number row beside its field and unit slot
            websocket-reason/          # Controls the WebSocket transport cannot use
            set-value/                 # Writes a store value into an unfocused input or textarea
          switches/                    # The React switch rows the settings pages share
          tabs/                        # The six tab controllers and the shell parts they share: TabGroup, scope lines, Advanced, open-and-focus
            talk/                      # The Talk first tab: its view, pace and day rows, cues and Advanced rows
            voice/                     # The Voice tab: its main rows and Advanced content
            character/                 # The Character tab: who she is, who is with her, then Advanced
            movement/                  # The Movement tab: its view, motion ports and gain preview
            connection/                # The Connection tab: the connection, what is allowed and the plugins, with the chat fields in Advanced
            general/                   # The General tab: the display, the user, the conversations and the help, with Developer Tools in Advanced
          settings-stage/              # The settings window's stage on its left: her room, the spot following the window's size, and her name plate
            room/                      # The day and night pictures of her room, with their provenance
      relation-shift/                # Relation shift: its detector, its staging, and the pet window's wiring
        ambient/                     # The relation shift detector: a crossing of an Attitude, its backend turn, and the shown attitude held until its staging ends
        ui/staging/                  # The staging her pet window plays for a relation shift: two click-through layers, eight transitions, and the player
        wire/                        # Wires this pet window's relation shift: the relation store, the Relations switch and the settings preview, and the staging on the stage
      relations/                     # This window's relations wiring
        wire/                        # rate_relation's targets and the ingress relations RPC
      mood/                          # Her resting face: the Mood in force at its resting weight while no cue owns the face
        ambient/                     # The resting-face watcher: the Mood read, one floor-crossing timer, and the ease
      settings-visit/                # Her Settings visit onto the settings stage
        ambient/                     # Her travel onto the stage spot and back, the entry pick, and the stage pin
      reminders/                     # Got it under a reminder the user asked for
        index.ts                     # The pet window's entry: the Got it wiring
        wire/                        # Shows the button while the reminder's line is on the bubble
      signals/                       # The signal chips and the inbox-push firing source
        index.ts                     # The pet window's and app's entry: the signals firing source and the signal-chip wiring
        dispatcher/                  # The inbox-push firing sources
        ui/                          # The signal chips, their groups and details sheet; rendered with React
        wire/                        # The signal-chip wiring: the chips, the fold store they share with the delegation chip, and the arrival callback
      step-aside/                    # Step aside, Resume, the screen lock and Click-through: the effective hold her turns and rendering read, and the holds' wiring
        index.ts                     # The pet window's and app's entry: the effective hold, the suspension, the holds client and the Click-through and presentation wiring
        ambient/                     # Her suspension: the frame loop, locomotion, the cut turn and the leave fade while the hold keeps her away or the screen is locked
        dispatcher/                  # The effective hold: Rest, Step aside, presentation and the screen lock, read by admission
        io/                          # The shell's hold commands and event, the screen-lock source, and the tray's Click-through check
        wire/                        # Wires one pet window's Click-through to its hit test and the tray check, and main's presentation hold
      threads/                       # Threads and Terminal: the store's view, the chip, the window, the firing source, the reaction, and the wiring
        index.ts                     # The pet window's and app's entry: the Threads client wiring, the chip, the tools, the turns
        threads-window.ts            # The Threads window's entry: its view and Terminal tab
        io/                          # yui.terminal and yui.threads: the shared terminals and the user's Threads as text
        dispatcher/                  # The Threads firing source: a snapshot diff's signal groups and the Threads that left input-required
        ambient/                     # Thread reactions: the count-edge and long-wait thresholds, and the reaction when she is free
        ui/                          # The Threads chip and the Threads window, and the Terminal tab's surfaces
          chip/                      # The Threads chip: the pill counting waiting Threads the user has not picked
          window/                    # The Threads window: its layout, the thread list and rail, the thread pane, the list splitter and resize handles, the panel's grow and hop, the relative times, and the turns menu
          terminal/                  # The Terminal tab surfaces: the terminal list, the Hangul input, the access line, and the Allow card
        wire/                        # The slice's wiring into app
          chip/                      # Main's ways into the Threads window: the chip, the tray's Terminal item and a bound Character menu's requests
          attach/                    # Main's attached Threads, wired by the chat turn in main's window only
          window/                    # The Threads window's wiring
          reaction/                  # Main's Thread reactions: the Threads client, the window, the chip's taps, presence, speech, the turn pipeline, the stage and the renderer
          turns/                     # The Thread turns wiring: the snapshot diff's groups offered to the signal buffers
      tool-panels/                   # The panels a turn's tool activity raises: the ring's kinds, the held kind, failed marks, her dominant hand, and the posture and switch edges
        index.ts                     # The pet window's entry: the panel state and its wiring
        dispatcher/                  # The panel state: what the turn's calls put on the ring and what the renderer shows
        wire/                        # The drawing side, and the posture, switch and reduced-motion edges
      unified/                       # The unified chat window: its cast row, composer, routing, close and open, and the routed message source
        index.ts                     # The pet window's and app's entry: the routed message source, its done signal, and main's window wiring
        unified-window.ts            # The unified window's entry: its view, the open-cast resolver, and the close wiring
        dispatcher/                  # The unified chat window's messages arriving as user turns
        ui/                          # The window's cast row, dialogue box, composer, recipient routing and per-preset commands; the cast row and `@` list render with React
          commands/                  # The unified composer's per-preset backend commands and their reply routing
        wire/                        # Main's wiring of the window: opening it while shown, its close, and the open-cast resolver
      user-motions/                  # The Character tab's motion rows: per-character places, variant groups and conversation switches, and the shared motion files
        index.ts                     # The slice's base entry: the Motions section facade and port types
        settings-window.ts           # The settings window's entry: adapts config, preset and store ports into the Motions section
        ui/                          # Custom motions rows, import/delete hooks, situation accordion and variant group controls
  src-tauri/                         # The Rust shell: the Tauri config, the per-window capabilities, and the native source
    tauri.conf.json                  # Transparent always-on-top pet window
    capabilities/                    # Per-window permissions; desktop.json holds the desktop-only plugin permissions
      app-commands.json              # The app commands outside the MCP host that every window may call; the terminal commands only the Threads window calls are in threads.json
      plugin-host-call.json          # main and pet-*: the MCP host snapshot, plugin tool calls and their cancel, and skill reads
      plugin-host-manage.json        # settings and settings-*: the MCP host snapshot, the catalog, install and update, remove, add from folder, enable, disable, retry, the log tail, and opening the log folder
    fixtures/mcp-test-plugin/        # Stdlib-only Python MCP server plugin the MCP host tests run
    src/                             # Rust shell
      mcp_host/                      # The MCP host: runs local plugins' MCP servers as YUI-hosted servers
        agent/                       # Plugins a character's agent adds: the preview and the spec's checks (put and remove are in `agent.rs`)
        add_plugin/                  # The add-plugin skill YUI ships: SKILL.md and its sibling documents
        builtin_skill.rs             # The built-in skills the app ships, with their files compiled in
      agent_ingress/                 # The agent-facing HTTP server: signals, avatar RPC, and Threads routes behind the host and origin guard
        threads/                     # The ingress Threads routes: the PUT /threads/<id> parse and its upsert into the ThreadStore
      local_access/                  # Session folder access and command allowances behind the Ask window: the local_* commands, the exec runner, and the local-access-snapshot event
      process/                       # Process trees, the login-shell PATH shared by the MCP host and local commands, and the exec guard that ends a command when the app is gone
      terminal/                      # The PTY terminals: the terminal_* commands, one Pty per terminal, its ordered input, and the screen reads
      threads/                       # The user's Threads: the model and store, the snapshot commands, and the dated jsonl disk
      preset_file/                   # The preset file (.yui): its manifest and validation, the VRM license inspection, and the PNG card export
      activity_record/               # The encrypted activity record: the transition detector, line cipher, keychain key, generation and day files, store and commands
      os_event_watcher/              # The OS polling loop: os_event to the webview, the frontmost and idle sample, and the drop-release probe
      foreign_window/                # Another app's window as a push target: the native check, the sideways move and the macOS Accessibility permission
      excluded_apps.rs               # The excluded-app list main syncs, and the check that refuses an app in front for capture, watching and the activity record
      login_item.rs                  # Start at login: reads and sets the login item (SMAppService on macOS, the Run key on Windows)
      step_aside.rs                  # Step aside: the manual and presentation holds, the delayed hide of her windows, and Resume
    tests/                           # The built app's guard mode, run as a real process
  fixtures/                          # JSON case tables the TS and Rust sanitizer tests both read
  plugins/                           # Plugins, independent of the app runtime: Rust crates (own `plugins-rust` CI job)
    README.md                        # The official plugins for readers, with the browser demo
    catalog.json                     # The official and community plugins; the plugin release workflow opens a PR that writes the official entries
    browser/                         # ego lite browser MCP server: one `browser` tool, a task space per preset
      src/                           # The browser plugin's Rust source: the MCP server, the `browser` tool, and the run pipeline behind it
    herdr/                           # herdr MCP server: four pane tools and a watcher that signals agent done/blocked (unix)
      src/                           # The herdr plugin's Rust source: the MCP server, its four tools, and the herdr CLI and ssh plumbing
        watch/                       # The watcher: one task per watched server, the ssh forwards, and the state-change signals
  coding-agents/                     # Coding-agent plugins Claude Code and Codex install from the `yui` marketplace
    README.md                        # The coding-agent plugins for readers, their install commands, and the coding-agent Threads
    yui-dev/                         # Skills for a coding agent that extends YUI: `skills/yui-plugin` (BUILD.md, CONTRIBUTE.md) and `skills/yui-wake-character`
    yui-notify/                      # Coding-agent Threads plugin installed from the `yui` marketplace: Claude Code and Codex hooks and `skills/setup`
  integrations/                      # Agent-specific adapters, independent of the YUI app runtime
    hermes/                          # The Hermes Agent adapter: setup docs and the gateway's websocket-transport plugin
      README.md                      # Hermes Agent integration (WebSocket setup and profile)
      persona/                       # The placement page that puts a built agent profile on a Hermes profile, and examples/yui, the agent profile built from the default Japanese card
      platform/                      # Hermes gateway websocket-transport plugin: one WebSocket carrying turns in and finished replies out (Python/uv)
        yui/src/tools/               # The client-declared tools: registration from hello.tools and tools frames, the blocking handler, and the per-chat pending calls
    openclaw/                        # The OpenClaw integration: the OpenClaw channel plugin that serves the WebSocket transport, the integration notes, and the connection setup skill
      README.md                      # OpenClaw integration: the plugin route, what works, security and cost
      channel/                       # The OpenClaw channel plugin `openclaw-yui` (TypeScript, its own npm package): the WebSocket server, turns into OpenClaw sessions, replies out as WebSocket frames
      persona/                       # The placement page that puts a built agent profile on an OpenClaw agent, and examples/yui, the agent profile built from the default Japanese card
      skills/yui-openclaw-setup/     # Step-by-step gateway and YUI connection setup with a check per step, and a symptom table
  skills/                            # Skill folders for the character's backend agent, copied into the agent's skill folder or fetched by raw URL
    README.md                        # The skills for readers: what each one teaches and how an agent takes it
    yui-speaking/                    # Backend-agnostic skill: reading the observation block, the five situations and answers, observation continuation, and the mood, relation and addressing tools
    yui-profile-build/               # Backend-agnostic skill: turn a character card into an agent profile (SOUL.md and a tastes skill) and place it on the backend agent
    thread-producer/                 # Backend-agnostic skill: a producer posts outside conversations (PRs, mail, chat) as view-only Threads, and the backend acts in the source when the user asks
    yui-control/                     # Backend-agnostic skill: the `yui_look_screen` and `yui_run` playbooks — screen, signed-in pages through the browser plugin, local MCP apps, terminals, Threads, settings, and file and command consent
    yui-daily-briefing/              # Backend-agnostic skill: scheduled producers write dated markdown briefings (scripts/briefing.py) that the backend agent speaks on first activity
    yui-own-time/                    # Backend-agnostic skill: regular time for the character's own interests, and the letters she writes
    yui-routine/                     # Backend-agnostic skill: co-working Focus, check-ins over WebSocket or `/signals`, daily goals and dated reflections in the agent's own memory
  mocks/                             # Standalone HTML mocks, one folder per screen; they link src/ui stylesheets by relative path (README.md)
  docs/                              # Design source of truth
    agent-guide/architecture/        # Architecture map of the client
      map.js                         # Modules, their parts, exchanges, and flows of src/ and src-tauri/src
      index.html                     # Viewer that draws a map data file when opened from disk
```

## Screen geometry

Every screen position and size outside the adapter is in **screen points**: global logical points, top-left origin, y down. A scale factor never leaves the adapter except on `ScreenMonitor.scaleFactor`, which the floor math compares, the keep-on-screen guard carries, and the screen query hands to the capture point, and the settings window's backing scale that the Windows dock writes with.

`src/io/window/geometry/tauri-frame-window.ts` is the one adapter to Tauri's window, monitor and cursor geometry. It gives a window's outer and content frame in points — on macOS through `window_frame_logical` in one native read (points, no scale), on Windows and Linux through Tauri's physical getters divided by the scale — the monitors' bounds and work areas in points, the cursor in points, the OS-native capture point, and the one frame writer (`set_frame_logical` on the current window). Consumers use `ScreenWindow { frame, moveTo, setFrame }`. The `screen-points` concept rule (`scripts/ci/concept-rules.json`, owner `screenWindow` in the adapter) forbids the raw Tauri names elsewhere, with an empty baseline.

Every coordinate the renderer returns is in the pet window's client CSS px: the DOM's own px, equal to canvas px while the stage fills the window, with no travel offset. Her body box is the rest-pose load box carried by the scene's live x and z (the peek pin, not the perch pin): its bottom centre is her standing feet, its projected span at those feet is her width, and the head bone over them is her height.

Her **footprint** is where she stands in screen points: `{ feet, box, seat }` from `createFootprintReader` (`src/io/window/geometry/footprint.ts`), which adds the real pet window's content origin to the three renderer probes and returns null when any probe is. Her body, not her window, meets a screen edge: the walk, the climb, the fall, the perch family and the window drop, the sitter, `move_to`, the screen tool, Ctrl+wheel and the pet's keep-on-screen guard all read the footprint. Companion window placement beside her (Ask, Letters, Artifact, Message, Unified, and Threads on first open) also anchors horizontally to `box.x` and `box.width` with the window frame's `y` and `height` through `petAnchorRect` (`src/io/window/geometry/beside-pet.ts`), falling back to the outer window frame when no footprint is available. A mover that holds a travel's virtual window takes an offset inside it as the footprint point minus that frame. The window frame stays the input for the scale-seam cut, the travel frame, the cursor origin, the Character menu window (`read-menu-placement.ts:26`), the placement fallback, the boot restore, and the `y` of the `move_to` top spots (her box tops at the head bone, so a body-based top would put her hair under the menu bar). The `footprint` concept rule allows the probe calls only in the reader and in the renderer; its baseline lists the sites that use a probe inside the pet window's own px.

The monitor under her feet is `monitorUnderFeet` in `screen-geometry.ts`: the monitor whose work area spans her feet's x and whose floor lies within `walk.floor_tolerance_px` of her feet (every caller passes it), then the half-open bounds test; the faller's seam snap passes its own floor test to `monitorWithFloorAt`. Bounds tests are half-open, as Tauri's own monitor lookup is, so feet on the floor of a monitor with no Dock or taskbar lie outside every monitor's bounds; the floor tolerance is this app's rule.

Worked example: a macOS three-monitor layout. In screen points a 1728×1117 screen sits at (0, 0) with scale 2, and two 1920×1080 screens sit at (878, −1080) and (−1042, −1080) with scale 1. Tauri reports the same layout in physical px, each at its own scale: (0, 0) 3456×2234, (878, −1080) 1920×1080, and (−1042, −1080) 1920×1080.

Known limits (#2396): on Windows, monitors of different scale give logical rectangles that can overlap, and a logical write is converted with the scale of the monitor the window is on now. On Windows and Linux a frame is read in three calls (position, size, scale), so a read while the window crosses a scale boundary can pair a position with the other scale. The Windows measurement is #2045.

## Feature slices

`src/` is ordered `contract`, `tauri-env`, `logger` → `config` → `renderer` → `settings` → `io` → `dispatcher` → `ambient` → `ui` → `features` → `app` → `windows`, and a folder or root file imports only from what sits to its left.

A product feature lives in one slice, `src/features/<name>/`, and a new feature opens its slice.

- **Segments.** Its files sit in the segments it uses: `io/`, `dispatcher/`, `ambient/`, `ui/`, `wire/`, each importing only those to its left.
- **Entries.** Its root `index.ts`, plus one root `<window>-window.ts` for each further window entry it serves, names what `app/`, `windows/` and the landing demo may use, in named re-exports only. A window then links only its own modules and stylesheets.
- **Imports.** A slice imports no other slice; `app/` composes slices.

Code with no product meaning stays in its layer: the stores in `settings/`, the transports in `io/`, the renderer, shared controls.

Any folder holds one feature's files or one sub-folder per feature, nested until a folder holds one feature (`io/window/pet/`). A flat folder that lists the files of two or more features side by side and tells them apart by a name prefix or suffix (`filler-*`, `*-section`) is an anti-pattern: split it before adding to it. A folder holding one feature's `wire-*` files in `app/`, or one `*-settings.ts` per backend under `settings/backend/`, is one feature's files.

Biome checks the import order among the layers, and `pnpm slices:check` (`scripts/ci/feature-slices.mjs`) checks the slices. `scripts/ci/feature-slices.json` lists the folders that keep their layer under `stay`; a new folder beside them opens a slice, or is listed with the `rule-change` label.

### Moving a feature into its slice

- `git mv` each folder whole into its segment, in a move-only commit.
- Fix relative imports.
- Add `index.ts`, and one `<window>-window.ts` per further window entry the feature serves, with named re-exports for what `app/`, `windows/` and `docs/landing/` import; a window's modules and stylesheets go only in its own entry.
- Point each importer at the index.
- Remove the moved folders from `stay` in `scripts/ci/feature-slices.json`.
- In `docs/agent-guide/architecture/map.js`, update `paths` and `wiring` strings (part ids stay) and claim `index.ts` in the slice's wiring part, then `pnpm map:fmt`.
- Update the `- **Surface:**` path in `DESIGN.md`.
- Update `<link href="../../src/…">` lines in `mocks/`.
- Move a VRT test's `__screenshots__/` folder with it.
- Edit `scripts/ci/concept-rules.json` baseline paths and `scripts/ci/logger-namespace.mjs` `KNOWN` paths of moved files; the PR then needs the `rule-change` label.
- Update `src/…` paths in `docs/`.
- Update this file's tree.
