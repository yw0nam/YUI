# What's new

Releases are listed newest first, and older releases are on [GitHub Releases](https://github.com/yw0nam/YUI/releases).

## v0.9.0

### Highlights

#### She speaks first, at a better moment

- Turn on **Remembers what I'm doing** and she speaks up when your work matches one of her reasons, such as an error that keeps coming back. A Google or Alibaba Cloud model on your own key picks the moment, her backend writes the words, and the record stays encrypted on your computer. It is off by default ([Noticing](../reference/noticing.md), [#2790](https://github.com/yw0nam/YUI/pull/2790)).
- News that can wait reaches her at a lull in your work, or after 30 minutes ([Signals ingress](../reference/signals-ingress.md), [#2780](https://github.com/yw0nam/YUI/pull/2780)).
- A reminder you asked for reaches you during a Focus or a Rest too, and stays until you press **Got it** ([Everyday routines](capabilities.md#everyday-routines-and-local-help), [#2731](https://github.com/yw0nam/YUI/pull/2731)).
- **Things to do**, beside the text input, starts Focus together, sets up a morning briefing, or sets a reminder 5 minutes before meetings. The last two need a connected agent ([Features](features.md), [#2745](https://github.com/yw0nam/YUI/pull/2745)).
- Ask her in one sentence for a morning briefing or a reminder before each meeting. She sets it up with a trial and asks whether to keep it ([Everyday routines](capabilities.md#everyday-routines-and-local-help)).

#### A Focus together

- During a Focus she sits in an armchair, keeps watch, and dozes when it stays quiet ([#2809](https://github.com/yw0nam/YUI/pull/2809)).
- Your agent is told that she dozed there and when she woke, so she can answer when you ask about it ([#2840](https://github.com/yw0nam/YUI/pull/2840)).
- A Focus of 25 or 50 minutes ends in a short break, and she asks whether to start another. At the break she can offer you a sheet she prepared ([Features](features.md), [#2744](https://github.com/yw0nam/YUI/pull/2744)).

#### She moves and reacts more

- While tools run, panels circle her and she works on one, standing, seated on a window, or in the armchair ([#2546](https://github.com/yw0nam/YUI/pull/2546), [#2818](https://github.com/yw0nam/YUI/pull/2818), [#2825](https://github.com/yw0nam/YUI/pull/2825)).
- When a tool fails or takes long, she looks puzzled at her panels. Comic marks show beside her head with some feelings, such as anger, and when you touch her. **Dominant hand** on **Character** makes her left-handed there ([#2578](https://github.com/yw0nam/YUI/pull/2578), [#2704](https://github.com/yw0nam/YUI/pull/2704), [#2550](https://github.com/yw0nam/YUI/pull/2550)).
- She stands differently when she is still and when she speaks, gestures at some of her sentences, and plays a motion your agent picks to its end ([Motions](motions.md), [#2836](https://github.com/yw0nam/YUI/pull/2836)).
- Her eyes, blinks and attention look more natural. She notices when you type or speak, and she looks thoughtful while you wait for a reply ([#2671](https://github.com/yw0nam/YUI/pull/2671), [#2676](https://github.com/yw0nam/YUI/pull/2676), [#2680](https://github.com/yw0nam/YUI/pull/2680), [#2691](https://github.com/yw0nam/YUI/pull/2691)).
- Pick **Rest**, **Step aside**, **Turn off** or **Reset chat** and she may push the button away once, unless a full-screen app or one of your **Excluded apps** is in front ([#2673](https://github.com/yw0nam/YUI/pull/2673)).
- Pick **Quit** and she takes the button and hugs it. While she is angry or embarrassed, or keeps her distance from you, she turns her head from a cursor that stays near her face. **Playful reactions** on **Movement** turns both off, along with the mouth tape below ([#2681](https://github.com/yw0nam/YUI/pull/2681), [#2737](https://github.com/yw0nam/YUI/pull/2737)).
- She climbs up from the bottom of the screen when YUI starts ([#2613](https://github.com/yw0nam/YUI/pull/2613)).
- Add your own `.vrma` clips on **Character**, under **Advanced** and **Motion files**. Under **Places by situation** they can replace a built-in clip, join her idle rotation, or become motions the agent picks ([Custom motions](motions.md#custom-motions), [#2620](https://github.com/yw0nam/YUI/issues/2620)).

#### Voice and replies

- **Push to talk**: hold a shortcut in any app, speak, and let go to send. Set it on **Voice** ([Push to talk](voice.md#push-to-talk), [#2684](https://github.com/yw0nam/YUI/issues/2684)).
- While her voice cannot speak, she wears tape on her mouth, holds a Notepad, and answers on a paper bubble. **Tape her mouth when muted** on **Movement** turns it off ([#2710](https://github.com/yw0nam/YUI/pull/2710), [#2715](https://github.com/yw0nam/YUI/pull/2715)).
- A long reply turns its pages with her voice. A code block or a table is shown and not read aloud ([#2652](https://github.com/yw0nam/YUI/pull/2652), [#2672](https://github.com/yw0nam/YUI/pull/2672)).
- When an Ask card arrives while she talks, she finishes her sentence, points at the card, and resumes afterwards ([#2612](https://github.com/yw0nam/YUI/pull/2612)).
- Style-Bert-VITS2 joins the voice servers ([Voice](voice.md#use-style-bert-vits2), [#2633](https://github.com/yw0nam/YUI/pull/2633)).

#### Settings and look

- The settings window has six tabs beside her room: Talk first, Voice, Character, Movement, Connection and General ([Settings](settings.md), [#2759](https://github.com/yw0nam/YUI/pull/2759)).
- The app has a rounder look in rose, with one family of icons ([#2754](https://github.com/yw0nam/YUI/pull/2754), [#2756](https://github.com/yw0nam/YUI/pull/2756)).
- The Character menu opens with six items and keeps the rest under **More** ([Controls](controls.md), [#2772](https://github.com/yw0nam/YUI/pull/2772)).
- A character with no photo shows a face drawn from her own model ([#2835](https://github.com/yw0nam/YUI/pull/2835)).
- YUI can start when you log in to your computer. She asks once in her speech bubble, and the switch is on **General** ([Start at login](settings.md#start-at-login), [#2649](https://github.com/yw0nam/YUI/issues/2649)).
- Her backend can show you a visual report in a window beside her ([#2733](https://github.com/yw0nam/YUI/pull/2733)).

#### For your agent

- `generate_express` takes an optional `strength` for an emotion: `low`, `medium` or `high` ([Client Context](../reference/client-context.md), [#2678](https://github.com/yw0nam/YUI/pull/2678)).
- A `yui_run` script can wait with `setTimeout`, and `yui_write_file` creates the missing folders of the file it writes ([Client Tools](../reference/client-tools.md), [#2779](https://github.com/yw0nam/YUI/pull/2779), [#2765](https://github.com/yw0nam/YUI/pull/2765)).

### Breaking changes

#### In the app

| Change | What you do |
| --- | --- |
| The OpenAI, Ollama, LM Studio, Groq and Google Gemini presets are removed. A stored URL of one of them connects as Custom on Chat Completions, with its address and model kept. | To connect an agent, pick OpenClaw or Hermes Agent on **Connection**. For any other server, open **Advanced**, find **Set it by hand**, and keep Custom on Chat Completions. |
| The free Gemini key under **No agent yet** is removed. | Install an agent from the guides that **No agent yet** links, or enter the address of a Chat Completions server there. |
| A Hermes or OpenClaw backend with no key refuses to start, on a loopback address too. | Hermes: run `hermes -p <profile> yui setup`, restart the gateway, and paste the output of `hermes -p <profile> yui key` on **Connection**. OpenClaw: set `channels.yui.key`, restart the gateway, and paste that key. |
| The switches for idle clips and agent motions are now set per character, and switches set before are not kept. | Turn off again any clip or motion you had turned off, on **Character**, under **Advanced** and **Places by situation**. |
| The plain-text log of the apps and window titles you had in front (`witness/` in the app data folder) is deleted at the first start. A new record is written only while **Remembers what I'm doing** is on ([Activity record](../reference/activity-record.md), [#2790](https://github.com/yw0nam/YUI/pull/2790)). | Copy the folder before you update if you want to keep it. |

#### In a backend, a script or a config file

| Change | What you do |
| --- | --- |
| The Responses transport (`chat_api: "responses"`) is removed. A stored `responses` setting falls back to Chat Completions. | Connect an agent over WebSocket, or set a Chat Completions server by hand. |
| The chat transport called Push is named WebSocket: `chat_api: "push"` is refused, and the value is `chat_api: "websocket"`. A stored `push` setting falls back to the bundled transport. | Pick OpenClaw or Hermes Agent again on **Connection** once. Change `configs/endpoints.json` only if you set it by hand. |
| The per-turn context is an `<observation>` block; it was `<client_context>`. The `yui` skill is retired ([Client Context](../reference/client-context.md), [#2698](https://github.com/yw0nam/YUI/pull/2698)). | Update your agent's YUI plugin with the app, and remove the installed `yui` skill. Update a parser of your own that reads the old tag. |
| `idle_lively` is removed, and `calm` is no longer a motion the agent picks. `startled`, `flustered` and `shy` join ([Agent vocabulary](motions.md#agent-vocabulary), [#2836](https://github.com/yw0nam/YUI/pull/2836)). | Drop both names from your prompts and automations. |
| `GET /avatar/state` answers `{body, output}`. In scripts, `yui.state.read()` carries the same `body` and `output`, and `yui.look.body()` is removed ([Client Tools](../reference/client-tools.md), [#2699](https://github.com/yw0nam/YUI/pull/2699)). | Read `body.position` and its neighbours, and call `yui.state.read()` for her body. |
| The result of `generate_express` names `accepted` cues; it named `applied` ones ([#2697](https://github.com/yw0nam/YUI/pull/2697)). | Update anything that reads `applied`. |
| Tool errors have new wording, and an adapter of an older release gives up on a tool that waits for your answer ([#2771](https://github.com/yw0nam/YUI/pull/2771)). | Update your agent's YUI plugin with the app. |
| Batched signals wait for a lull, 30 minutes at most. The five-minute batch and `signals.catchup` are removed ([#2780](https://github.com/yw0nam/YUI/pull/2780)). | Send `urgent` for what must not wait. |
| The herdr plugin 0.4.0 sends one signal group per window of time, with an `event_id` of `window:<ms>`; it was `<machine>:<pane>` ([#2688](https://github.com/yw0nam/YUI/pull/2688)). | Update rules that match the old id. |
| The bundled WebSocket adapters answer 403 to a browser page that is neither the app nor on a loopback address ([#2592](https://github.com/yw0nam/YUI/pull/2592)). | Serve a web client of your own from a loopback address. |
| `configs/emotion_registry.json` lists `candidates` and `variants` per emotion; `vrm_expression` and `fallback` are removed ([#2690](https://github.com/yw0nam/YUI/pull/2690)). In `configs/motions.json`, `interrupt_policy: "queue"` is refused ([#2573](https://github.com/yw0nam/YUI/pull/2573)). | Rewrite a changed `emotion_registry.json` in the new shape. In `motions.json`, change `queue` to `replace` or `ignore`. |
| The Irodori voice direction is `tags`, `scope` and `style_caption`; `caption` and the emoji `tags` are removed ([Voice direction](tts-emotion/irodori.md), [#2852](https://github.com/yw0nam/YUI/pull/2852)). | Run an Irodori server that serves a v5 checkpoint. Update the voice object your backend sends, or the prompt that lists the old emoji. |

### Fixes and smaller changes

#### Character and voice

- Light skin and white clothes keep their colour, and plain-material characters are lit on every side ([#2838](https://github.com/yw0nam/YUI/pull/2838), [#2842](https://github.com/yw0nam/YUI/pull/2842)).
- She no longer jumps when she leaves a window seat, and stays on screen when a view window change resizes her canvas ([#2832](https://github.com/yw0nam/YUI/pull/2832), [#2849](https://github.com/yw0nam/YUI/pull/2849)).
- The built app's character window stays transparent ([#2829](https://github.com/yw0nam/YUI/pull/2829)).
- A sentence no longer breaks inside `3.14` or `config.json` ([#2651](https://github.com/yw0nam/YUI/pull/2651)).
- A reply that carries only an emotion no longer ends the motion she is playing ([#2609](https://github.com/yw0nam/YUI/pull/2609)).
- A sentence you stop while it loads stays silent ([#2800](https://github.com/yw0nam/YUI/pull/2800)).
- YUI does less work while she idles, and asks the system less often while she sits on a still window ([#2799](https://github.com/yw0nam/YUI/pull/2799), [#2805](https://github.com/yw0nam/YUI/pull/2805)).

#### App

- **Developer Tools** opens from **General**, under **Advanced** ([#2604](https://github.com/yw0nam/YUI/pull/2604)).
- A new interactive landing page shows an agent getting a body right in the browser ([#2850](https://github.com/yw0nam/YUI/pull/2850)).
- File search reaches Desktop, Documents and Downloads ([#2787](https://github.com/yw0nam/YUI/pull/2787)).
- With the herdr plugin, she is told to ask you before she answers a coding agent's approval ([#2781](https://github.com/yw0nam/YUI/pull/2781)). From 0.5.0, an approval you answered at the terminal leaves its signal chip ([#2810](https://github.com/yw0nam/YUI/pull/2810)).

#### OpenClaw and Hermes Agent

- Hermes Agent: YUI's tools survive a plugin reload, and memory no longer grows with each turn ([#2786](https://github.com/yw0nam/YUI/pull/2786), [#2801](https://github.com/yw0nam/YUI/pull/2801)).
- Hermes Agent: after **Reset chat** a new tool call no longer waits behind an old one, and reports held while YUI was closed no longer force a spoken reply ([#2812](https://github.com/yw0nam/YUI/pull/2812), [#2696](https://github.com/yw0nam/YUI/pull/2696)).
- OpenClaw: a reply you missed is kept, and a dead connection is dropped so that later replies are held for you ([#2802](https://github.com/yw0nam/YUI/pull/2802), [#2814](https://github.com/yw0nam/YUI/pull/2814)).
- OpenClaw: the background-work chip no longer keeps work that a gateway restart ended ([#2739](https://github.com/yw0nam/YUI/pull/2739)).

## v0.8.1

### Highlights

#### Hermes Agent

- One command sets up the YUI platform on a Hermes profile: `hermes -p <profile> yui setup --port <port>`. It turns the platform on, sets its address and toolsets, and creates the key when the profile has none. `hermes gateway setup` lists YUI too and asks only for the port ([Install the plugin](https://github.com/yw0nam/YUI/blob/main/integrations/hermes/platform/yui/docs/install.md), [#2539](https://github.com/yw0nam/YUI/pull/2539)).
- `hermes yui key` prints the key that goes into YUI's Connection page. A new key is stored as `YUI_PLATFORM_KEY` in the profile's env file, and a key already in `platforms.yui.extra.key` stays in use ([#2539](https://github.com/yw0nam/YUI/pull/2539)).
- The plugin's version is the app's, so `hermes plugins list` shows which YUI release a host runs ([#2536](https://github.com/yw0nam/YUI/pull/2536)).

#### Connection

- The app and the backend's integration each name their release when they connect. When the two differ, the connection stays up and the status label shows a notice once, with **Open Connection** ([Push transport](../reference/websocket-transport.md), [#2541](https://github.com/yw0nam/YUI/pull/2541)).
- The Connection page then names both releases. For OpenClaw or Hermes Agent, **Copy prompt** gives the agent the prompt that sets its side to the app's release ([#2541](https://github.com/yw0nam/YUI/pull/2541)).

### Breaking changes

| Change | What you do |
| --- | --- |
| The Connection page's key command for Hermes Agent is `hermes yui key`; it was `hermes config get --raw platforms.yui.extra.key` ([#2539](https://github.com/yw0nam/YUI/pull/2539)). | Nothing, unless your Hermes profile runs the plugin of an older release. Then install the plugin of this release, which adds the command: choose **Copy prompt** on the Connection page and give it to your agent. |

### Fixes and smaller changes

#### Hermes Agent

- Under one gateway that serves several profiles, the plugin reads each profile's own `YUI_PLATFORM_KEY` and no longer the default profile's ([#2538](https://github.com/yw0nam/YUI/pull/2538)).
- The plugin's README lists what it does on your machine: the port it listens on, the key, the files it writes, and that it sends no request of its own ([#2538](https://github.com/yw0nam/YUI/pull/2538)).

## v0.8.0

### Highlights

#### Character and windows

- **Step aside** in the Character menu or the tray takes her and her open windows off the screen, stops her moving and talking, and holds her own turns until you choose **Resume**. Locking the screen also stops her, and **Click-through** lets the mouse pass through her window ([Controls](controls.md#step-aside)).
- The speech bubble recedes after she speaks, and the status label rests as icons. On Settings › Listening and bubble, **Bubble display** picks **Recede**, **Keep until dismissed** or **Voice only**, which hides the reply while her voice speaks ([Controls](controls.md), [#2518](https://github.com/yw0nam/YUI/pull/2518)).
- Cards that wait for your answer, such as an Ask, a Settings request or a Plugin request, open in an **Ask window** beside her, and she points at an Allow card. Several queue as 1/N, and an Ask can hold up to four questions, answered together in one send ([Controls](controls.md), [#2287](https://github.com/yw0nam/YUI/pull/2287), [#2321](https://github.com/yw0nam/YUI/pull/2321)).
- Closing the text input with **Esc**, **Talk**, a dock or a pop-out keeps what you typed and its attachments, and an open input follows a pop-out or a dock with its draft. Only a send empties the field ([Controls](controls.md#text-input), [#2405](https://github.com/yw0nam/YUI/pull/2405), [#2411](https://github.com/yw0nam/YUI/pull/2411)).
- A character's window can no longer open a window under another character's name, so it cannot borrow that character's permissions ([#2526](https://github.com/yw0nam/YUI/pull/2526)).

#### Relations and focus

- Her backend can set a **Mood** through `set_mood`: a lasting emotion with a short reason that fades on its own. It shows on the Settings stage and sets her resting face, and an angry Mood can keep her on the stage to sulk. The **Mood** switch on the **Together** page turns it off and hides it ([Client tools](../reference/client-tools.md#set_mood)).
- When her attitude toward you shifts, a heart-count icon shows it in settings and on the Character menu, with a line under her name. She plays one short staging for each shift, and a shift the backend causes gives her one turn to speak ([How she feels about you](capabilities.md#how-she-feels-about-you), [#2237](https://github.com/yw0nam/YUI/pull/2237)).
- Head pats, chest and hips taps, and idle clips follow how she feels about you: warmer clips when her attitude is warm or close, cooler ones when it is cold or hostile. The idle clips are grouped as Close, Neutral and Distant, and with the **Relations** switch off she uses the Neutral clips ([Motion catalog](motions.md#idle-pools-per-closeness), [#2221](https://github.com/yw0nam/YUI/pull/2221)).
- When a **Focus** ends, on time or with **End now**, she takes one turn about it. The lines and signals she was holding ride along on that same turn ([Client context](../reference/client-context.md#focus-ended), [#2316](https://github.com/yw0nam/YUI/pull/2316)).

#### Voice and settings

- The **Voice** page adds a Qwen3-TTS provider with reference voices. Drop an audio clip or choose **Add from file**, enter the speaker name and the consent recording ID, and the new voice can then be selected or deleted ([Voice](voice.md#add-a-qwen3-tts-reference-voice)).
- The **Voice** page has a tuning row for each parameter of the active provider, such as speed, and each character keeps its own values. Every speech request carries the defaults, so a speed of 1 is sent even if you never open the page ([Voice](voice.md#voice-tuning), [#2362](https://github.com/yw0nam/YUI/pull/2362)).
- At a custom OpenAI-compatible TTS URL, the **Voice** page takes pasted voice IDs, as Fish Audio does, and each URL keeps its own list. The official OpenAI URL still shows its 13 built-in voices ([Voice](voice.md#use-an-openai-compatible-tts-server), [#2361](https://github.com/yw0nam/YUI/pull/2361)).
- The free Gemini key, the OpenAI, Ollama, LM Studio, Groq and Google Gemini presets, and the `responses` transport are deprecated and removed in v0.9.0 ([#2499](https://github.com/yw0nam/YUI/issues/2499)). The `push` and `chat_completions` transports stay ([Connect a backend](connect-a-backend.md)).
- The default character card is now the v3 Yui persona in Japanese, Korean and English, and a card field holds 8000 characters instead of 4000. A card you already edited keeps its text, and **Reset** picks up the new default. The card reaches Chat Completions and Responses only, not push ([Cards](cards.md), [#2527](https://github.com/yw0nam/YUI/pull/2527)).

#### Local files and commands

- She can read and search local files under a folder you allow. The first read under a folder she cannot yet reach asks on an Ask card in her window, and once you choose **Read & edit** on that card, she can also write a new file or edit one exact substring ([Client tools](../reference/client-tools.md#yui_read_file), [#2448](https://github.com/yw0nam/YUI/pull/2448), [#2452](https://github.com/yw0nam/YUI/pull/2452)).
- Drop files or folders onto a character window to attach them to your next message. They appear as **File** or **Folder** pills in the composer, and she reads them only when you send ([Client tools](../reference/client-tools.md), [#2451](https://github.com/yw0nam/YUI/pull/2451)).
- She can run a non-interactive shell command in a local folder. Each new command asks on an Ask card, where you choose **Deny**, **Run once** or **Allow this command here for this session**. ([Client tools](../reference/client-tools.md#yui_exec), [#2456](https://github.com/yw0nam/YUI/pull/2456)).
- **Allow every command until I quit** on the Ask card runs every command without asking, behind a warning, until YUI quits or you choose **Turn off** on her status label ([#2511](https://github.com/yw0nam/YUI/pull/2511)).
- With screen requests on, your backend can look at a display with the built-in `yui_look_screen` tool, which takes an optional monitor number. It replaces `yui.look.screen()` in `yui_run` ([Client tools](../reference/client-tools.md#yui_look_screen), [#2440](https://github.com/yw0nam/YUI/pull/2440)).

#### Backend agents and plugins

- When OpenClaw asks you a question with its `ask_user` tool, it appears as an Ask card, and your answer goes back to the agent. The OpenClaw setup skill adds the tool to the agent's allowed tools ([#2356](https://github.com/yw0nam/YUI/pull/2356), [#2357](https://github.com/yw0nam/YUI/pull/2357)).
- When OpenClaw wants to run a command, or a plugin asks for approval, the request opens as an Ask card with **Allow Once**, **Always Allow** and **Deny**, instead of a `/approve` text message. The card closes when another reviewer answers or the request expires ([#2504](https://github.com/yw0nam/YUI/pull/2504)).
- A character's agent can add, update or remove a plugin, but only after you press **Allow** on a Plugin request card, which shows the plugin's facts and key values. You run any plugin skill by typing `/<plugin>:<skill>` ([Plugins](plugins.md#added-by-an-agent), [#2238](https://github.com/yw0nam/YUI/pull/2238)).
- In herdr 0.3.0, a pane's `done` or `blocked` state reaches your backend only after it has held for 30 seconds, so a prompt you answer at the terminal within that time sends nothing ([#2517](https://github.com/yw0nam/YUI/pull/2517), [#2523](https://github.com/yw0nam/YUI/pull/2523)).
- Each turn she starts herself leaves one record line when it ends: spoken, silent, expired or dropped, with the holds that kept it waiting. A cue that comes due while you are away now waits instead of vanishing. A backend reads the last hours through `yui.waiting.ended(hours?)` in `yui_run` to answer "why didn't you say anything?" ([Client tools](../reference/client-tools.md#ended-candidates), [#2530](https://github.com/yw0nam/YUI/pull/2530)).

#### Guides

- **Write a backend** is a new guide that walks through the push contract step by step for anyone building a backend. The plugin guide also has a smallest plugin to copy ([Write a backend](write-a-backend.md), [Write a plugin](write-a-plugin.md#smallest-plugin), [#2528](https://github.com/yw0nam/YUI/pull/2528)).
- **Add a motion** is a new guide for adding a motion clip and its catalog entry ([Add a motion](add-a-motion.md), [#2525](https://github.com/yw0nam/YUI/pull/2525)).
- Two skills, `yui` and `yui-speaking`, tell the backend agent behind a character how to reply through YUI. The router `yui` says which skill to read and when, and `yui-speaking` covers speech, silence and Express cues ([#2529](https://github.com/yw0nam/YUI/pull/2529)).
- On the push transport YUI sends no card, so your backend agent carries the persona. The **yui-profile-build** skill turns a character card into an **agent profile**, a `SOUL.md` persona and a tastes skill ([yui-profile-build](https://github.com/yw0nam/YUI/blob/main/skills/yui-profile-build/SKILL.md), [#2532](https://github.com/yw0nam/YUI/pull/2532)).
- The skill places the agent profile on Hermes Agent and on OpenClaw. Each has a placement page and an example built from the default Japanese card ([#2532](https://github.com/yw0nam/YUI/pull/2532), [#2533](https://github.com/yw0nam/YUI/pull/2533)).

### Breaking changes

| Change | What you do |
| --- | --- |
| Positions use screen points everywhere: `GET /avatar/state` `position` is the character window's top-left in screen points, not physical pixels ([#2414](https://github.com/yw0nam/YUI/pull/2414)). | Nothing, unless your backend reads `position` from `GET /avatar/state` as physical pixels. Then read it as screen points. Each stored position resets once. |
| The stored setting `yui.bubble-persist` is removed with no migration, and `yui.bubble-display` replaces it. The `yui_run` settings row `bubble.keep` is removed too ([#2518](https://github.com/yw0nam/YUI/pull/2518)). | Nothing, unless you chose **Keep bubble** or your backend sets `bubble.keep`. Then set **Bubble display** again on Settings › Listening and bubble, and change `bubble.keep` to `bubble.display`. |
| A Push turn that the backend starts on its own plays nothing during **Rest**, a **Focus** or an Active hours span set to Off. The turn still ends and reports usage ([#2429](https://github.com/yw0nam/YUI/pull/2429)). | Nothing, unless your backend starts Push turns that must be spoken during a hold. Then post those reminders to `POST /signals`, which holds them and delivers them after the hold clears. |
| The tool result text `error: a settings request is already waiting` and `error: a request is already waiting` is removed, because a request now queues ([#2287](https://github.com/yw0nam/YUI/pull/2287)). | Nothing, unless your backend matches those two `error:` results: a request now queues instead of failing. Drop that match; a request now waits its turn in the Ask window. |
| Without the macOS **Screen Recording** permission, a screenshot is refused, and no wallpaper-only picture is sent. The `screenshot source:` line ends with `(not attached: the macOS Screen Recording permission is off)`, and `yui_look_screen` returns `error: screen recording permission is off` ([#2313](https://github.com/yw0nam/YUI/pull/2313)). | Nothing, unless your backend reads the `screenshot source:` line or calls `yui_look_screen`. Then handle the new line and error, and grant **Screen Recording** to get a real capture. |
| The OpenClaw preset's Responses route and its token setup path are removed. OpenClaw moves to the push transport on port 18647, through the `openclaw-yui` channel plugin, which needs OpenClaw 2026.11.12 or later. The preset field `tokenCommand` is renamed `keyCommand` ([#2213](https://github.com/yw0nam/YUI/pull/2213)). | Update `openclaw-yui` from npm. If you ran OpenClaw through the old Responses setup, also pick **OpenClaw** on the **Connection** page, choose **Copy prompt**, and give it to an agent with a shell on the gateway's computer. Then paste the key that `openclaw config get channels.yui.key` prints. |
| The Hermes yui plugin's tools appear only on the yui platform, so Telegram, Discord and the CLI no longer see `generate_express` or the client tools. Hermes Agent older than v1.0.0 skips the plugin ([#2489](https://github.com/yw0nam/YUI/pull/2489)). | Update Hermes Agent to v1.0.0 or later with `hermes update`. Then reinstall the yui platform plugin from the v0.8.0 tag with the [install skill](https://github.com/yw0nam/YUI/blob/main/integrations/hermes/platform/yui/skills/yui-platform-install/SKILL.md) and restart the gateway. |
| The top-level Ask fields `ask.prompt`, `ask.choices`, `ask.multiple`, `ask.text` and `ask.placeholder`, and the top-level `choice`, `choices` and `text` on `answer` frames, are removed. `ask.questions` (one to four) and `answer.answers` replace them ([#2321](https://github.com/yw0nam/YUI/pull/2321)). | Nothing, unless your push backend sends the top-level Ask fields or reads top-level `choice`, `choices` or `text` from an answer. Send `ask.questions` and read `answer.answers` instead ([Ask fields](../reference/websocket-transport.md#ask-fields)). |
| An `ask` with a question that has no choices and `text: false` is malformed, and the Ask is dropped ([#2325](https://github.com/yw0nam/YUI/pull/2325)). | Nothing, unless your backend sends such a question. Then give the question at least one choice, or `text: true`. |
| On the Responses transport, a turn's images come before its text, the same order Chat Completions uses. Nothing replaces the old order, and there is no setting for it ([#2346](https://github.com/yw0nam/YUI/pull/2346)). | Nothing, unless your Responses backend reads the first content part as the text. The text is now the last part, so read that instead. |
| The Express cue arguments `emotion_text` and `caption`, the vocabulary keys `emotion_text_mode` and `emotion_text_map`, and the file `configs/emotion_text/<provider>.json` are removed. A **voice** object, shaped by the active TTS provider's `voice_schema`, replaces them. A voice that fails the schema is dropped, and the sentence is spoken plain ([#2368](https://github.com/yw0nam/YUI/pull/2368)). | Nothing, unless your backend or a prompt names `emotion_text` or `caption`. Then update the app and the backend plugin together, and have the backend fill `voice` to the `voice_schema` it reads, echoing `voice_spec_id` on each Push cue that carries it ([Voice direction](tts-emotion/index.md)). |
| `yui.look.screen(monitor?)` is removed from `yui_run`, with no compatibility shim. The built-in `yui_look_screen` client tool replaces it, and runs on the main window under Tauri ([#2440](https://github.com/yw0nam/YUI/pull/2440)). | Nothing, unless a script calls `yui.look.screen(monitor?)` inside `yui_run`. Then call `yui_look_screen({ monitor? })` instead. On OpenClaw, add `yui_look_screen` to `tools.alsoAllow`; the [setup skill](https://github.com/yw0nam/YUI/blob/main/integrations/openclaw/skills/yui-openclaw-setup/SKILL.md) lists the names in step 3. |
| `stage.stay_chance` and `stage.emotion_decay_min` are removed from `configs/avatar.json`, and the stage validator no longer reads them. The **Mood** decides whether she stays on the stage ([#2478](https://github.com/yw0nam/YUI/pull/2478)). | Nothing, unless your `configs/avatar.json` sets `stage.stay_chance` or `stage.emotion_decay_min`. Then delete those keys, since they are ignored. |
| The config key `stage.entry_families` in `configs/avatar.json` is replaced by `stage.entry_sets`, and the validator reads only the new key. The log namespaces `come-along`, `wire-come-along` and `stage-slot` and the `come_along_*` events are now `settings-visit`, `wire-settings-visit`, `stage-spot` and `settings_visit_*`, and the log field `slot` is now `stageSpot` ([#2223](https://github.com/yw0nam/YUI/pull/2223)). | Nothing, unless your `configs/avatar.json` sets `stage.entry_families`. That file fails validation, so rename the key to `stage.entry_sets`. If you read those log names or the `slot` field, read the new ones. |
| At a custom OpenAI-compatible TTS URL, the 13 OpenAI built-in voices are no longer listed, and a voice picked there before does not carry over. The **Voice** page takes pasted voice IDs there ([#2361](https://github.com/yw0nam/YUI/pull/2361)). | Nothing, unless you picked a voice at a custom OpenAI-compatible URL. Then paste the voice ID once on the **Voice** page. |
| A stored **Waiting list intro (several)** override applies only to two or more candidates. One candidate reads its own **Waiting list intro (one)** wording ([#2324](https://github.com/yw0nam/YUI/pull/2324)). | Nothing, unless you saved a **Waiting list intro (several)** override. Then set **Waiting list intro (one)** too, if you want singular wording. |
| `integrations/hermes/desire/`, the Hermes-side desire sidecar, is removed with no replacement. Character relationship state lives only in YUI ([#2406](https://github.com/yw0nam/YUI/pull/2406)). | Nothing, unless you run the Hermes desire sidecar. Then stop running it, since nothing replaces it. |
| The `type:"skip"` lines leave `turns_YYYY-MM-DD.jsonl`, and a `type:"candidate"` line carries the same facts ([#2530](https://github.com/yw0nam/YUI/pull/2530)). | Nothing, unless a script reads `type:"skip"` lines from `turns_*.jsonl`. Then read the `type:"candidate"` lines instead. A paced candidate shows `holds: ["gap"]`, and a screen reaction refused while away shows `outcome: "dropped"` with `reason: "not_present"`. |
| The log field `band` in `relation_rated` and `relation_set` is replaced by `attitude`. Local records written before this change keep the old `band` key ([#2219](https://github.com/yw0nam/YUI/pull/2219)). | Nothing, unless you read the `band` log field or the old `band` key in local turn records. Then read `attitude` instead. |


### Fixes and smaller changes

#### Chat and turns

- A **Stop** also drops a **Focus** completion that was queued behind the turn you stopped, so she does not speak right after **Stop** ([#2330](https://github.com/yw0nam/YUI/pull/2330)).
- With TTS off, or after a voice fails, a sentence with no motion cue no longer sends her back to idle, so the motion from an earlier sentence plays out. A sentence with only an emotion cue still changes her expression ([#2331](https://github.com/yw0nam/YUI/pull/2331)).
- In the unified chat, a default character with a blank card answers to the name the composer shows, **Unnamed character**. A typed `@Unnamed character` used to match nobody, and a chip pick showed `@default` in the backlog ([#2329](https://github.com/yw0nam/YUI/pull/2329)).
- A stopped Push turn stays stopped after its `turn_end`: a late tool call for that turn does not run, and it gets `error: turn stopped` ([#2484](https://github.com/yw0nam/YUI/pull/2484)).
- The first-activity cue is part of **Scheduled greetings**, so turning **Scheduled greetings** off turns it off too. There is no separate switch for it ([#2292](https://github.com/yw0nam/YUI/pull/2292)).

#### Motion

- The idle and expression rows on the **Motion and desktop** page show each motion's id, such as `calm` or `happy`. The wave clips are now `hi_01` and `hi_02`, and the yawn clip is `stretch`. No stored setting holds those names ([#2212](https://github.com/yw0nam/YUI/pull/2212)).
- Her spine no longer jumps when a motion ends on a held frame, and cursor gaze no longer builds up on a held head ([#2283](https://github.com/yw0nam/YUI/pull/2283)).
- A motion that starts while another is still blending now blends from the pose on screen, so her upper body does not snap ([#2304](https://github.com/yw0nam/YUI/pull/2304)).
- If you drag her while she walks to the settings stage and that walk fails, she stays where you left her. Before, the next stage spot sent her to the settings stage again ([#2296](https://github.com/yw0nam/YUI/pull/2296)).
- A request that arrives as she sits back down after a ledge stroll no longer makes her point at the window ([#2295](https://github.com/yw0nam/YUI/pull/2295)).
- Motion that exits or pulses on the character windows, chips and settings controls now settles without cutting off early, and reduced-motion users keep the feedback without the movement ([#2481](https://github.com/yw0nam/YUI/pull/2481)).

- Speech bubbles lose their end marker and glide when the composer opens or closes, and holding a chip to fold it shows a ring that fills over half a second ([#2483](https://github.com/yw0nam/YUI/pull/2483)).

#### Falls and drops

- A `stand` drops her from where she is, so a stand sent during a climb down no longer leaves her floating. A stand from a seat or a peek drops her to the floor, or onto a lower window ([#2427](https://github.com/yw0nam/YUI/pull/2427)).
- When an agent avatar command fails, she drops from where she stands instead of staying where the command stopped her. A drag during the command still takes over ([#2435](https://github.com/yw0nam/YUI/pull/2435)).
- A drop that arrives as a cancelled fall starts now waits for that start and then lands her, instead of being refused ([#2459](https://github.com/yw0nam/YUI/pull/2459)).

#### Position and screen

- Her body, not her window, now meets the screen edge when she walks, climbs or falls ([#2421](https://github.com/yw0nam/YUI/pull/2421)).
- A fall or a climb that starts during a travel measures her feet where she is drawn, not one view offset away ([#2416](https://github.com/yw0nam/YUI/pull/2416)).
- `move_to`, `GET /avatar/state` and the screen tool find the monitor under her feet with the same tolerance her walk uses, so feet just below a floor no longer report no monitor ([#2426](https://github.com/yw0nam/YUI/pull/2426)).
- Ctrl+wheel resizes her in whole points, so her feet no longer sink a fraction of a point on each notch ([#2425](https://github.com/yw0nam/YUI/pull/2425)).
- On a 120 Hz display, her camera orbit, her pins and her lip-sync settle at the same speed as on 60 Hz, where they used to converge twice as fast ([#2410](https://github.com/yw0nam/YUI/pull/2410)).
- On macOS a window's frame is read in one step, so a move between displays of different scale can no longer put the Character menu at twice or half its place ([#2450](https://github.com/yw0nam/YUI/pull/2450)).

#### Windows and text input

- The message window's dock button reaches full opacity when you hover it or Tab to it ([#2308](https://github.com/yw0nam/YUI/pull/2308)).
- The text input in the character, message and unified windows takes the speech bubble's cloud styling. Inputs in Ask, Threads and Settings keep their old corners ([#2317](https://github.com/yw0nam/YUI/pull/2317)).
- The status label shows a small, still eye whenever screen watch is on. It does not pulse ([#2318](https://github.com/yw0nam/YUI/pull/2318)).
- After you take the action on a text-input error, such as **Connect**, **Change key** or **Stop starting conversations**, the message clears and the cursor returns to the field ([#2326](https://github.com/yw0nam/YUI/pull/2326)).
- After you dock the message window with its text input open and pop it out again, the input opens again. Before, **Talk**, `/`, the summon hotkey and a tap were all ignored ([#2404](https://github.com/yw0nam/YUI/pull/2404)).
- If a window fails to render, it shows a fallback with the window's name, a **Reload window** button and a **Copy error** button, and the rest of the window keeps working ([#2274](https://github.com/yw0nam/YUI/pull/2274)).
- Her floating windows join every macOS Space, fullscreen apps included, instead of staying behind when another app goes fullscreen ([#2443](https://github.com/yw0nam/YUI/pull/2443)).

#### Local files and commands

- Only the **Threads** window can open, type into or answer for your terminals. A character's window can no longer approve a terminal access request you never saw ([#2461](https://github.com/yw0nam/YUI/pull/2461)).
- Each character's folder access, terminal access and plugin state belong to that character alone, and a character's window can no longer use another character's ([#2506](https://github.com/yw0nam/YUI/pull/2506)).
- A local file tool refused by ordinary file permissions now reports `error: permission denied` instead of raising the macOS Privacy notice. The notice still appears for a privacy refusal from macOS ([#2460](https://github.com/yw0nam/YUI/pull/2460)).
- On macOS and Linux, a command that `yui_exec` started now stops when YUI is killed, so a crash or force quit no longer leaves it running ([#2476](https://github.com/yw0nam/YUI/pull/2476)).

#### Hermes Agent

- A Hermes cron job set to `deliver: yui` now reaches her wherever it was made, not only from a chat. A `deliver: all` job includes her when a home channel exists ([#2194](https://github.com/yw0nam/YUI/pull/2194)).
- The Hermes setup skill installs the YUI platform plugin with `hermes plugins install`, pinned to the release commit, instead of copying a downloaded folder. Hermes setup now needs git on the machine ([#2218](https://github.com/yw0nam/YUI/pull/2218)).
- After `hermes plugins install --force` into a running Hermes Agent, the yui plugin's tools and the chat's `generate_express` schema no longer stay missing until the gateway restarts. The plugin registers them at every turn start ([#2442](https://github.com/yw0nam/YUI/pull/2442)).
- A tool call that Hermes refuses now shows as **failed** in the tool chip, not as running and then done ([#2490](https://github.com/yw0nam/YUI/pull/2490)).
- Hermes Agent v1.0.0 runs the yui platform plugin without a code change, and the two Hermes install skills say which steps were checked on it ([#2487](https://github.com/yw0nam/YUI/pull/2487)).

#### OpenClaw

- The OpenClaw setup skill has you run the plugin install and the key command in your own terminal, and each config change the agent makes waits for your approval ([#2226](https://github.com/yw0nam/YUI/pull/2226)).
- On OpenClaw 2026.11.12, YUI's client tools stay directly visible to the model, so it no longer has to search for them before calling one ([#2233](https://github.com/yw0nam/YUI/pull/2233)).
- On OpenClaw's Claude CLI runtime, YUI's tools now reach the model, which before got none of them ([#2242](https://github.com/yw0nam/YUI/pull/2242)).
- An OpenClaw agent with no YUI persona now gets YUI's speaking rules on turns it delivers to a YUI chat, including the `generate_express` cues that set her expressions ([#2244](https://github.com/yw0nam/YUI/pull/2244)).
- On OpenClaw you can attach images to a turn, and image tool results up to 4 MiB reach the agent, as they already do on Hermes Agent ([#2441](https://github.com/yw0nam/YUI/pull/2441)).

#### Plugins and signals

- A backend agent that lists a plugin's tools also sees that plugin's skills, and `help("plugin:<name>")` for a name that is not a skill now lists the skills it can read ([#2470](https://github.com/yw0nam/YUI/pull/2470), [#2475](https://github.com/yw0nam/YUI/pull/2475)).
- During the MCP handshake YUI advertises that it takes signal notifications, so a shared MCP server can send signals only to hosts that support them ([#2412](https://github.com/yw0nam/YUI/pull/2412)).
- A character's agent can write her own filler phrases through `yui.settings`, one list for each moment she fills, in her filler language. Each list holds up to 10 lines of 80 characters ([#2477](https://github.com/yw0nam/YUI/pull/2477)).
- A new [`skills/yui-routine`](https://github.com/yw0nam/YUI/blob/main/skills/README.md) skill, and a calendar reference for `yui-daily-briefing`, show a backend agent how to use its own scheduler and calendar with **Focus**, the daily briefing and Threads ([#2418](https://github.com/yw0nam/YUI/pull/2418)).

#### Voice

- Her mouth opens at the same speed at 60 Hz and 120 Hz, and it opens about 50 ms sooner at 60 Hz than before ([#2415](https://github.com/yw0nam/YUI/pull/2415)).
- A TTS address typed with a trailing `/v1` no longer sends requests to `/v1/v1`. The field still shows what you typed; only the address the requests use changes ([#2468](https://github.com/yw0nam/YUI/pull/2468)).
- A server address typed with a trailing `/` no longer sends `//` in its requests, for chat, speech and the voice lists alike ([#2462](https://github.com/yw0nam/YUI/pull/2462)).

#### Settings and connection

- On the **Connection** page, the OpenClaw key row says **Paste the key**, not a gateway key, because the gateway token grants the agent's shell and tools. Choosing **Change** on a connected agent also clears the "Connected" line ([#2215](https://github.com/yw0nam/YUI/pull/2215)).
- The **Connection** page recommends an agent first. A free Gemini key starts with proactive speech off, and the switch **She starts conversations on her own** turns it on ([#2319](https://github.com/yw0nam/YUI/pull/2319)).
- When a settings page fails to render, only that page shows the fallback. The character header, search and rail keep working, and the page renders again when you select it ([#2278](https://github.com/yw0nam/YUI/pull/2278)).
- The settings panel no longer leaves an empty 28px band above its header ([#2309](https://github.com/yw0nam/YUI/pull/2309)).
- The settings section for how words are read is now **Pronunciation list** in English. The Korean and Japanese labels stay ([#2223](https://github.com/yw0nam/YUI/pull/2223)).

#### Names and context

- Each character has one display name: her card name, or **Unnamed character** when the card is blank. The tray menu labels are localized ([#2320](https://github.com/yw0nam/YUI/pull/2320)).
- **Developer Tools › Advanced Settings** has a **Client context wording** section, where you can edit the lines of `<client_context>` that the backend reads. Clickable `{{var}}` chips insert a variable at the cursor, and an unknown placeholder shows a warning without blocking the save ([#2322](https://github.com/yw0nam/YUI/pull/2322)).
- A voice or VRM model you delete in one window stays deleted in the others, and an open list in another window repaints without it ([#2372](https://github.com/yw0nam/YUI/pull/2372)).

#### App and plugins

- A plugin whose server command is `npx` or `uvx` now starts from the installed app, which before saw only the system PATH. A plugin skill can also link to its sibling documents, which `help("plugin:<skill>/<file>.md")` returns ([#2234](https://github.com/yw0nam/YUI/pull/2234)).
- Starting YUI no longer runs every side effect in your shell's startup files, such as restarting an SSH tunnel, each time it reads PATH for plugin servers. Startup files can check `YUI_RESOLVING_ENVIRONMENT` to skip such lines ([#2439](https://github.com/yw0nam/YUI/pull/2439)).
- The plugin guide has a four-tier guide to choosing a plugin path in [Contribute a plugin](contribute-a-plugin.md), and the plugin, card and skill pages link to a GitHub Discussions hub for sharing ([#2417](https://github.com/yw0nam/YUI/pull/2417)).
- Feature ideas now go to **Discussions › Ideas** through one short form, and the issue chooser sends you there. Issues stay for bugs and agreed work ([#2508](https://github.com/yw0nam/YUI/pull/2508)).
- The plugin catalog now lists **fm27**, the Football Manager 27 bridge, as the first community plugin ([#2515](https://github.com/yw0nam/YUI/pull/2515)).
- The README gains a **Privacy** section that says where your data goes: chat goes to the address you set on the Connection page, speech to the speech-recognition server, and her voice to the voice server. Screen capture is off by default, and settings and API keys sit in local storage as plain text ([#2494](https://github.com/yw0nam/YUI/pull/2494)).

### Known issues

- Fish Audio's `s2.1-pro-free` model, which **Turn on voice** on the Voice page sets, still answered after its stated free end date of November 30, 2026, when checked on December 3, 2026. The preset stays ([#1813](https://github.com/yw0nam/YUI/issues/1813)).
- OpenAI shuts down `tts-1`, `tts-1-hd` and `gpt-4o-mini-tts` on January 6, 2027. The OpenAI TTS provider preset sets `gpt-4o-mini-tts`, which shuts down with them ([#2375](https://github.com/yw0nam/YUI/issues/2375)).
- On OpenClaw's Codex runtime, a reply arrives whole, through the agent's `message` tool, so sentence-by-sentence streaming does not happen ([OpenClaw integration](https://github.com/yw0nam/YUI/blob/main/integrations/openclaw/README.md)).

## v0.7.0

### Highlights

#### Character and windows

- Right-click her to open the Character menu. It replaces the quick card, and its columns hold Talk, **Rest**, Settings, Body, Voice, Pace and More. The main window's menu also holds **Listen** ([Controls](controls.md)).
- **Rest** holds her own turns until it ends. Pick **For 1 hour**, **Until tonight**, **Until tomorrow morning**, **Until I turn it off**, **Focus 25 min** or **Focus 50 min**, and **End now** stops it. **Until tonight** is not offered from midnight to 8:00 ([Controls](controls.md)).
- When the settings window opens, she walks onto a stage on its left, and goes home when it closes. If you are dragging her as it opens, she stays on the desktop, and an angry character may stay and sulk ([Controls](controls.md)).
- Active hours set how often she speaks up first, span by span, and the Proactive page sets one base pace for every character ([Features](features.md#proactive-and-context), [Configuration](../reference/configuration.md#guardrails)).

#### Threads and plugins

- **Attach to chat** in the Threads window sends chosen Threads with your next message, and the backend reads each one by id ([Threads](../reference/threads.md#attach-to-chat)).
- Threads are read-only. Replies to outside conversations belong to the backend agent, so YUI keeps no answer path ([Threads](../reference/threads.md)).
- Thread reactions are on by default. When 3 Threads wait, or a Thread has waited 10 minutes, or you tap the Threads chip, she sits on the Threads window with a curious look and says a line when the window is closed or covered, except after your tap. The Proactive page turns it off or changes those thresholds ([Threads](../reference/threads.md#thread-reactions)).
- The official herdr plugin lets a character watch and answer coding agents in herdr panes, and the backend can type into them. Install it from the **Plugins** page. Use it instead of yui-notify for the same agents, since both would report the same session. On Windows it carries the tools only ([herdr](https://github.com/yw0nam/YUI/blob/main/plugins/herdr/README.md)).

#### Settings and backend

- The Connection page opens on a choice of agent: **OpenClaw**, **Hermes Agent** or **No agent yet**. Copy the agent's setup prompt and let the agent set up its side, then paste the gateway token (OpenClaw) or key (Hermes Agent) it gives you. The Hermes Agent key row names `hermes config get --raw platforms.yui.extra.key` ([Connect a backend](connect-a-backend.md)).
- Voice and Listening have their own pages. **Voice** holds the voice server, and **Listening and bubble** holds the STT server address, model and language, one setting for every character ([Voice](voice.md)).
- An agent's request to change settings shows as a card. One click allows or denies a single change. With several, check the ones to allow ([Client tools](../reference/client-tools.md#settings-request)).
- The backend reads and changes YUI through `yui_run`, which runs a short script against the `yui` API ([Client tools](../reference/client-tools.md#yui-run)). It asks a lot of the model's tool calling and coding, and weaker models lose results ([Model requirements](../reference/client-tools.md#model-requirements)).
- The `yui-control` skill under `skills/` tells the backend to call `help()` once per conversation before any YUI task ([yui-control](https://github.com/yw0nam/YUI/blob/main/skills/yui-control/SKILL.md)).
- A `.yui` preset file carries a preset's card, VRM and voice. Drop one on the settings window, or use **Import…** on the Persona page, and it becomes a new preset ([Cards](cards.md#preset-file)).
- The Responses and Chat Completions transports work against OpenClaw. The packaged v0.6.0 could not talk to OpenClaw ([Connect a backend](connect-a-backend.md)).

### Breaking changes

| Change | What you do |
| --- | --- |
| The coding-agent plugins move to `coding-agents/`, and the `yui-plugin` and `yui-wake-character` skills move into the `yui-dev` plugin ([#1909](https://github.com/yw0nam/YUI/pull/1909)). | Nothing, unless your Claude Code or Codex install uses the `plugins/yui-notify` path, or a raw URL under `skills/yui-plugin` or `skills/yui-wake-character`. Install `yui-notify` and `yui-dev` from the `yui` marketplace instead. |
| The `thread-producer` skill leaves yui-notify for `skills/thread-producer/`, and the backend agent runs it ([#2107](https://github.com/yw0nam/YUI/pull/2107)). | Nothing, unless you invoke `/yui-notify:thread-producer`. Install the skill from `skills/thread-producer` in your backend agent. |
| The factorio plugin and the rimworld-companion skill leave main ([#1910](https://github.com/yw0nam/YUI/pull/1910), [#1911](https://github.com/yw0nam/YUI/pull/1911)). | Nothing, unless you run one of them. Check out `archive/factorio` or `archive/rimworld-companion`. |
| The `sit_down` and `stand_up` motions and their clips are removed ([#1914](https://github.com/yw0nam/YUI/pull/1914)). Seat changes crossfade into `window_sit`. | Nothing, unless a custom `configs/motions.json` entry names `sit_down` or `stand_up`. Remove that entry. |
| The Hermes platform plugin needs Hermes Agent v0.23.2 or later ([#1960](https://github.com/yw0nam/YUI/pull/1960)). | Update Hermes Agent to v0.23.2 or later. Older versions lack `attempt_text_response`, which the plugin calls. |
| A v0.6.0 Hermes platform plugin does not handle the `tools` frame the client sends, and it waits 20 s for `yui_run` where the current plugin waits 125 s. The plugin runs from the same commit as the client, and its frames carry no version field ([install](https://github.com/yw0nam/YUI/blob/main/integrations/hermes/platform/yui/docs/install.md)). | Copy the plugin from the same commit as the app each time you update the app. |
| `min_gap_ms` and `quiet_after_turn_ms` leave `configs/screen.json` ([#2011](https://github.com/yw0nam/YUI/pull/2011)). | Nothing, unless you edited those keys: the keys are ignored; delete them. Set the wait after a conversation under **Advanced** on the Proactive page. |
| The speech-recognition (STT) server address, model and language are one setting for every character, and the per-character STT fields are removed with no migration ([#2178](https://github.com/yw0nam/YUI/pull/2178)). | Enter the STT server address, model and language once more on **Listening and bubble**. |
| Signal rows recorded before this build drop from the History page on load. The transcript is kept ([#2181](https://github.com/yw0nam/YUI/pull/2181)). | Nothing. |
| The herdr plugin 0.2.0 sends `done` as a batched signal and gives each pane one event id, and its label leads with the title ([#2181](https://github.com/yw0nam/YUI/pull/2181)). | Update herdr on the **Plugins** page. |
| The total hourly limit and its pause are removed. `tier2_max` and `urgent_max` remain ([#2068](https://github.com/yw0nam/YUI/pull/2068)). | Nothing, unless you set `overall_max` or `cooldown_ms` in `configs/guardrails.json`: the keys are ignored; delete them. A stored total limit is dropped on load. |
| The JSON card export, which v0.6.0 labels Export card, is replaced by **Export preset (.yui)** and **Export card only (PNG)…** ([#1939](https://github.com/yw0nam/YUI/pull/1939)). | Export a `.yui` file or a PNG card instead. A `.yui` file holds the card as `card.json`. |
| The client tools `look`, `yui_tool_describe`, `yui_tool_call` and `plugin_skill`, and the on-demand tools `threads_list`, `threads_search` and `terminal_*`, are removed. The backend reaches them through `yui_run` ([#2084](https://github.com/yw0nam/YUI/pull/2084), [#2148](https://github.com/yw0nam/YUI/pull/2148)). | Nothing, unless your backend calls those tools by name or reads the on-demand tool and plugin skill lines of the client context. Call `yui_run` and use the `yui` namespaces ([Client tools](../reference/client-tools.md#yui-run)). |
| yui-notify posts Threads without asks, and it no longer waits for an answer. Its `wait` settings and the Claude Code inbox socket are removed ([#2105](https://github.com/yw0nam/YUI/pull/2105)). | Nothing, unless your yui-notify configuration sets `wait.stop` or `wait.permission`: the keys are ignored; delete them. Answer Claude Code and Codex at their own terminals. Update yui-notify with the commands in its [README](https://github.com/yw0nam/YUI/blob/main/coding-agents/yui-notify/README.md). |
| Threads are read-only. A `PUT` to `/threads/<id>` ignores `ask`, and the answer routes `GET /threads/<id>/answer` and `GET /threads/answers` are removed ([#2106](https://github.com/yw0nam/YUI/pull/2106)). | A producer that waits for answers stops waiting. It posts Threads and reads replies from its own source ([Threads](../reference/threads.md)). |
| Chat Completions frames the client context in `<client_context>` tags, not in a bare `client_context:` system message ([#2159](https://github.com/yw0nam/YUI/pull/2159)). | Nothing, unless your Chat Completions backend parses the bare prefix. Match the tagged block instead. |
| `recent_cap` leaves `configs/screen.json`, and the client context drops the `recent switches` lines. Signal stamps read as local time with an age, such as `@12:31 local, 9min ago` ([#2168](https://github.com/yw0nam/YUI/pull/2168)). | Nothing, unless you set `recent_cap` or your backend reads the `recent switches` lines or the ISO signal stamp. |

### Fixes and smaller changes

#### Chat and turns

- A scheduled greeting that came due while the proactive gap held waits for the gap within its 120-minute window, instead of being dropped for the day ([#1980](https://github.com/yw0nam/YUI/pull/1980)).
- A greeting dropped on the same tick as an idle check-in comes due again once the gap opens ([#2010](https://github.com/yw0nam/YUI/pull/2010)).
- Sending from the unified chat window counts as your activity for idle check-ins ([#2159](https://github.com/yw0nam/YUI/pull/2159)).
- Each preset keeps its own delegation history ([#2159](https://github.com/yw0nam/YUI/pull/2159)).
- A signal payload string cannot carry `<client_context>` tags into the prompt ([#1925](https://github.com/yw0nam/YUI/pull/1925)).
- An admitted addressed turn carries an `exchange:` line with how far the characters' exchange has gone, and a reply without `address_character` ends it ([#2169](https://github.com/yw0nam/YUI/pull/2169)).
- Her own lines that cannot speak yet, because Rest, the proactive gap or a running turn holds them, wait in the waiting list and go out together as one turn. The bubble's trigger line says why she spoke ([#2168](https://github.com/yw0nam/YUI/pull/2168)).
- The client context gains `do not disturb:` and `waited:` lines for backend authors ([Client context](../reference/client-context.md)).
- Chat Completions and Responses turns run up to eight tool round trips, where v0.6.0 allowed three ([#2141](https://github.com/yw0nam/YUI/pull/2141)).

#### Windows and characters

- A seated character follows her host window when the user moves or resizes it ([#1916](https://github.com/yw0nam/YUI/pull/1916)).
- Her soles stand on the floor for any VRM during grounded motions ([#1952](https://github.com/yw0nam/YUI/pull/1952)).
- A sit or stand started while the pet window is hidden finishes at once ([#1950](https://github.com/yw0nam/YUI/pull/1950)).
- Going to and from the settings stage, she vanishes and lands when the stage is on another monitor or far away. An angry character may stay on the desktop and sulk ([#2116](https://github.com/yw0nam/YUI/pull/2116)).
- The Character menu shifts up to stay inside the window, and it opens, swaps lists and closes in one motion ([#2127](https://github.com/yw0nam/YUI/pull/2127)).
- The chip column groups urgent signals by source, one row per source, with the newest label and a `+N` button that unfolds the group in place. A chip leaves once the character speaks about its state ([#2131](https://github.com/yw0nam/YUI/pull/2131), [#2181](https://github.com/yw0nam/YUI/pull/2181)).
- The chip column always fits the window. It moves up for the speech bubble and the Ask card, then folds delegation, batched and Threads rows, and the oldest urgent groups, into one `+N` fold button ([#2181](https://github.com/yw0nam/YUI/pull/2181)).
- The chip details sheet fits again when the chip column moves ([#2140](https://github.com/yw0nam/YUI/pull/2140)). Dismiss on the last signal chip closes the sheet at once ([#1954](https://github.com/yw0nam/YUI/pull/1954)).
- The motion catalog gains 16 client-played motion ids that the backend cannot choose (`broker_publish: false`). When the purchased `thinking` clip is absent, she plays the free `thinking_free` stand-in ([#2115](https://github.com/yw0nam/YUI/pull/2115)).

#### Threads and terminals

- Thread reactions start on a tap of the Threads chip, when the waiting count reaches its threshold (3 by default), or when a Thread has waited its threshold (10 minutes by default). A Thread update alone does not start one ([#1957](https://github.com/yw0nam/YUI/pull/1957)).
- A Thread reaction plays motion: the Threads window jellies open, hops when raised, and she lands with a bounce ([#1948](https://github.com/yw0nam/YUI/pull/1948)).
- Thread turns is a device-wide setting, off by default, that can give the main character a turn for notable Thread updates or for every update ([#1921](https://github.com/yw0nam/YUI/pull/1921)).

#### Voice and settings

- The free Google Gemini key on the Connection page checks the key it holds, and a failed turn names its next step ([#2012](https://github.com/yw0nam/YUI/pull/2012)).
- An Active hours span whose start equals its end covers the whole day ([#1998](https://github.com/yw0nam/YUI/pull/1998)).
- The settings rail shows icons only when its labels would not fit, and a long character name ellipsizes in it ([#2060](https://github.com/yw0nam/YUI/pull/2060), [#2137](https://github.com/yw0nam/YUI/pull/2137), [#2139](https://github.com/yw0nam/YUI/pull/2139)).
- Segmented controls in settings select on Space, not Enter; arrows wrap, and Home and End do nothing ([#2071](https://github.com/yw0nam/YUI/pull/2071)).

#### App and plugins

- The macOS build declares 11.0 as its minimum system version, which the binary already required ([#1997](https://github.com/yw0nam/YUI/pull/1997)).
- A workflow's run button reads the response status, so an HTTP error answer shows a failure ([#2067](https://github.com/yw0nam/YUI/pull/2067)).
- The plugin release zip includes the plugin's `skills` folder ([#2082](https://github.com/yw0nam/YUI/pull/2082)).
- A YUI-hosted MCP server sends signal groups through an MCP notification ([#2085](https://github.com/yw0nam/YUI/pull/2085)).

### Known issues

- Fish Audio announced `s2.1-pro-free`, which **Turn on voice** on the Voice page sets, as free through November 30, 2026. If its free access has ended, speech fails and the bubble says the voice cannot speak ([#1813](https://github.com/yw0nam/YUI/issues/1813)).
- OpenAI shuts down `tts-1`, `tts-1-hd` and `gpt-4o-mini-tts` on January 6, 2027. The OpenAI TTS provider preset sets `gpt-4o-mini-tts` ([#2171](https://github.com/yw0nam/YUI/issues/2171)).

## v0.6.0

### Highlights

- The settings window has a **Plugins** page, where you install an official or community plugin from the Catalog and turn it on ([Plugins](plugins.md)).
- A plugin's tools and skills reach the backend through three bridge tools, `yui_tool_describe`, `yui_tool_call` and `plugin_skill`, and the Terminal and Threads tools load on demand ([Client Tools](../reference/client-tools.md)).
- The `browser` tool comes from the official `browser` plugin, which you install from the Catalog ([Plugins](plugins.md)).
- The **Terminal** tab in Threads opens host terminals you share with the backend. The backend needs your **Allow** first ([Terminal tools](../reference/client-tools.md#terminal-tools)).
- **Default** reasoning effort sends no effort, so the model applies its own default ([Connect a backend](connect-a-backend.md)).
- The **Waiting for you** chip opens the Threads window. **Mark read** takes a Thread off the Waiting tab; its open ask stays answerable from All ([Threads](../reference/threads.md)).
- yui-notify posts Threads for coding agents. On macOS, a Codex permission request posts without an ask while Codex's host app is in front. It also ships the `/yui-notify:thread-producer` skill ([yui-notify](https://github.com/yw0nam/YUI/blob/main/coding-agents/yui-notify/README.md)).
- A backend's approval or clarify question reaches you as an **Ask** card, which can take several choices ([Threads](../reference/threads.md)).
- Type `/` in the text input to run the backend's commands, such as `/status`, over push ([Push transport](../reference/websocket-transport.md)).
- **Quick start** on the **Connection** page takes a free Gemini key to a first conversation. Voice is optional, and **Maybe later** skips it ([Connect a backend](connect-a-backend.md)).
- The bundled character is VRoid's AvatarSample_A. The **Body** page links to VRoid Hub for free models ([Installation](installation.md)).

### Breaking changes

| Change | What you do |
| --- | --- |
| yui-notify removes `agent.*` signals, `events.*` configuration, and `test --delivery`. | Hooks post Threads without character turns, and Codex answers through synchronous hooks. Configure `endpoint`, `wait.stop`, and `wait.permission`, and use `test` to send a completed Thread ([yui-notify](https://github.com/yw0nam/YUI/blob/main/coding-agents/yui-notify/README.md)). |
| The `briefing.py migrate` command, the daily briefing's one-time folder move, is removed ([#1652](https://github.com/yw0nam/YUI/pull/1652)). | Nothing, unless your spool holds day folders at its root: move them into `reports/` by hand. |
| The Expression Broker connection is removed, and client-declared tools carry expression cues ([#1654](https://github.com/yw0nam/YUI/pull/1654)). | Nothing, unless you set `broker_base_url`: the key is ignored. A backend that does not pass a request's tools to its model carries expression cues only on Push, so set **Type** in the Chat section of the **Connection** page to **Push** ([Push transport](../reference/websocket-transport.md)). |
| `POST /agent-event` is removed ([#1655](https://github.com/yw0nam/YUI/pull/1655)). | Nothing, unless a hook posts to `/agent-event`: post a signals envelope to [`/signals`](../reference/signals-ingress.md) instead. |
| The `immediate` delivery class and a `/signals` request without an envelope are removed ([#1656](https://github.com/yw0nam/YUI/pull/1656)). | Nothing, unless a producer sends `immediate` or no envelope: send `urgent` or `batched` inside an envelope. |
| The factorio server moves to `plugins/factorio`, and the avatar, desktop-control, shell-sandbox, browser-cdp and router servers under `Mods/` are removed ([#1674](https://github.com/yw0nam/YUI/pull/1674)). | Nothing, unless you run one of the removed servers or factorio from a checkout: the servers' folders are gone, and factorio runs from `plugins/factorio`. |
| `address_character.to` and `rate_relation.toward` drop their enum of open presets, and each turn lists the open characters instead ([#1686](https://github.com/yw0nam/YUI/pull/1686)). | Nothing, unless your backend picks those arguments from the enum: it reads the `open characters:` line in the client context ([Client Context](../reference/client-context.md)). |
| Reasoning effort starts at **Default**, which sends no effort, and an unknown stored value reads as **Default** ([#1700](https://github.com/yw0nam/YUI/pull/1700)). | A preset that stored **None** keeps it. Pick **Default** once to let the model apply its own. |
| The built-in `browser` tool, the **Allow browser use** switch, and the `yui.browser` setting are removed; the tool comes from the official `browser` plugin ([#1704](https://github.com/yw0nam/YUI/pull/1704)). | Install the `browser` plugin on the **Plugins** page and turn it on ([Plugins](plugins.md)). |
| The bed scene, `go_to_bed`, the lying posture, and the wake line are removed ([#1757](https://github.com/yw0nam/YUI/pull/1757)). | Remove `go_to_bed` from your backend's `body_action` choices. `POST /avatar/command` rejects it as an unknown action. |
| A Chat Completions response with a cue and no text gets an answer, whatever its `finish_reason` ([#1796](https://github.com/yw0nam/YUI/pull/1796)). | A backend that ends a cue-only turn with `finish_reason: "stop"` as silence gets a follow-up request. Answer with an empty follow-up to stay silent. |
| AvatarSample_A replaces Sendagaya Shino as the bundled default VRM ([#1850](https://github.com/yw0nam/YUI/pull/1850)). | Nothing, unless you used Sendagaya Shino: a stored selection of it loads the default. Add your own copy with **Add from file…** in the **Body** page's VRM section. |
| Push Stop covers the newest 200 turn ids, not every outstanding turn ([#1880](https://github.com/yw0nam/YUI/pull/1880)). | Nothing, unless a backend leaves more than 200 turns unfinished and needs Stop to reach the older ones. |
| The loopback ingress serves one request per connection, with read deadlines and at most 64 open connections ([#1884](https://github.com/yw0nam/YUI/pull/1884)). | A producer that reuses one keep-alive connection for many posts must open a new connection for each request. Headers must arrive within 5 seconds, and the body within 10 seconds ([`/signals`](../reference/signals-ingress.md)). |

### Fixes and smaller changes

#### Chat and turns

- `address_character` hands a message to another character only when the user asks for the handoff ([#1695](https://github.com/yw0nam/YUI/pull/1695)).
- Enum-mode `emotion_text` takes a sequence of table tags ([#1727](https://github.com/yw0nam/YUI/pull/1727)).
- Speech bubbles drop HTML that Markdown does not produce, such as forms ([#1789](https://github.com/yw0nam/YUI/pull/1789)).
- A turn that hits a rate limit (HTTP 429) shows one plain line ([#1801](https://github.com/yw0nam/YUI/pull/1801)).

#### Windows and characters

- Signal chips stay inside the strip beside the character at every window size ([#1679](https://github.com/yw0nam/YUI/pull/1679)).
- The signal details sheet stays inside the pet window, and opening it never scrolls the page ([#1697](https://github.com/yw0nam/YUI/pull/1697)).
- The character's soles stand on the floor line at their near edge ([#1761](https://github.com/yw0nam/YUI/pull/1761)).
- The Threads and delegation chips fold in a narrow pet window ([#1767](https://github.com/yw0nam/YUI/pull/1767), [#1773](https://github.com/yw0nam/YUI/pull/1773)).
- On macOS 26.2, the Threads window's resize edges show a resize cursor ([#1782](https://github.com/yw0nam/YUI/pull/1782)), and the settings hint dot shows the pointer cursor ([#1788](https://github.com/yw0nam/YUI/pull/1788)).
- VRoid VRM 0.x models show surprised, curious, and embarrassed expressions ([#1848](https://github.com/yw0nam/YUI/pull/1848)).

#### Threads and terminals

- The Threads store targets 200 Threads, but keeps Threads that wait for an answer, so it can hold more ([#1885](https://github.com/yw0nam/YUI/pull/1885)).
- In the Threads, Terminal, delegation, and workflow lists, a click, the focused row, and the scroll position survive a snapshot ([#1894](https://github.com/yw0nam/YUI/pull/1894)).
- The Ask card's buttons and text field show a visible focus ring, and a folded delegation chip keeps its accessible name ([#1829](https://github.com/yw0nam/YUI/pull/1829), [#1831](https://github.com/yw0nam/YUI/pull/1831), [#1839](https://github.com/yw0nam/YUI/pull/1839)).
- At most 16 terminals can be open at once ([#1881](https://github.com/yw0nam/YUI/pull/1881)).
- The Terminal tab sends whole Hangul syllables typed through WebKit's Korean IME ([#1783](https://github.com/yw0nam/YUI/pull/1783)).
- Copying inside tmux in a Terminal reaches the system clipboard ([#1793](https://github.com/yw0nam/YUI/pull/1793)).

#### Voice and settings

- TTS recovers when the voice server starts after the app ([#1847](https://github.com/yw0nam/YUI/pull/1847)).
- The Connection page shows whether the STT and TTS servers answer. **Reconnect** appears when a server cannot be reached or does not answer in time ([#1871](https://github.com/yw0nam/YUI/pull/1871)).
- A text size setting, five steps from 90% to 140%, scales the text in every window ([#1775](https://github.com/yw0nam/YUI/pull/1775)).

#### App and plugins

- The daily briefing page reads as a ruled reference sheet, with one lead item per section ([#1649](https://github.com/yw0nam/YUI/pull/1649)).
- The macOS build carries an ad hoc signature, so the first launch offers **Open Anyway** in System Settings instead of refusing the app as damaged ([#1696](https://github.com/yw0nam/YUI/pull/1696)).
- A running plugin states its tool count once on the **Plugins** page ([#1707](https://github.com/yw0nam/YUI/pull/1707)).
- The `browser` plugin 0.1.1 starts ego lite outside its job on Windows, and a stalled screenshot is bounded ([#1754](https://github.com/yw0nam/YUI/pull/1754)).
- Plugin servers stop cleanly: Windows waits for the process, and macOS and Linux clean up what a killed app left ([#1755](https://github.com/yw0nam/YUI/pull/1755), [#1756](https://github.com/yw0nam/YUI/pull/1756)).

### Known issues

- If Fish Audio ends free access to `s2.1-pro-free`, the voice model that Quick start sets by default, speech fails and the bubble only says the voice cannot speak ([#1813](https://github.com/yw0nam/YUI/issues/1813)).
