# Relation UI references: how games and companion apps show a bond growing

Research date: 2026-11-30 (three passes). Read Part A first: the third pass re-framed the question around AI agent apps and companion apps (YUI is not a game); Part B holds the game references from the first two passes. Ticket: https://github.com/yw0nam/YUI/issues/2195. Decisions: https://github.com/yw0nam/YUI/issues/2190.

Question: how do the games and companion apps this audience uses show a bond with a character growing, and what do they give at each step? The answers feed the Relation growth mock: a Character menu row with her Band and a 5-segment glyph, a short glyph beside her at a Relation shift, and Band-dependent body reactions.

Method: every claim below has a source URL that was read on 2026-11-30. Most pages were read with a fetch tool. The key quotes were checked again in a browser: Blue Archive (bluearchive.wiki, gamerch), Persona 5 (Game Developer, wikiwiki.jp), Tokimeki Memorial (Game Watch, Famitsu), Uma Musume (kamigame), Gakuen Idolmaster (Famitsu) and Stardew Valley (official wiki). Where a claim describes what a screenshot shows, I viewed that image, and the image URL is the source. Japanese quotes are given in the original, followed by a translation. This file replaces the text of the two earlier passes on this branch.

## Overview of the game references (passes 1 and 2)

| Reference | Bond at rest | Step up | Step down |
|---|---|---|---|
| Blue Archive | Level number in the MomoTalk profile | MomoTalk message, "Relationship Up" voice line, story, Memorial Lobby | None found |
| Persona 5 / Royal | Confidant menu: rank and next bonus | Full-screen "RANK UP!" card, new ability | None (stated) |
| Tokimeki Memorial | 7 face icons on Yoshio's report | Behaviour: she accepts and makes invitations | Bomb icon, rumour message, explosion |
| Cupid Parasite (otome) | "Love" screen in the pause menu | "Love Surge": animated hearts on a reply | None found |
| Uma Musume | 5-tick gauge under a small portrait, 4 colours | Orange at 80; rainbow aura and cut-in | Rare event choices (−5) |
| Gakuen Idolmaster | Heart with "Lv6" beside the idol's name | "親愛度LvUP 7 → 8" overlay, conversation scenes | None found |
| Love Live! SIFAS | Bond Lv on the idol's Episodes page | Voice line, episode, Bond Board | None found |
| Genshin Impact | "Friendship 10" row with a thin bar | Voice lines, stories, namecard | None found |
| Zenless Zone Zero (HSR has none) | Trust track in the Agent file | Icon above her head, then a voiced conversation | Sources disagree |
| Fire Emblem: Three Houses | Support letters C to S, "+" arrow | A support conversation per rank | Points can drop; no rank loss found |
| Stardew Valley | 10 hearts per villager; coloured circle in dialogue | Heart events; loved-gift heart icon | Daily decay and disliked gifts |
| Desktop Mate | No bond stat | Head pat plays a voice line | n/a |
| VPet-Simulator | Likability glyphs on a character panel | No staging | Likability drops on low mood, no staging |
| Zeta | No built-in stat; creators write one into the text | n/a (text only) | n/a |
| Replika | XP level with the relationship status below it | Coins on level-up | None found |

## Part A. Apps people keep open (third pass)

Frame from the owner, 2026-11-30: YUI is an AI agent app, not a game. A 3D character is the body of the user's own agent. Her Relation toward the user shows as one row at the top of a small right-click Character menu and, for a few seconds beside her, at a Relation shift. This part looks first at AI companion apps and at mascot or pet apps that sit next to the user's work, and uses the game sections (Part B, sections 1 to 15) only as secondary material.

Method for this part: pages read in ego-browser (Replika help center, App Store pages, Decrypt, Duolingo blog, Gigazine, tolans.com, pickle.com) or with a fetch tool (GitHub READMEs, Hermes docs, Apple HIG). Each image kept was opened and viewed; what it shows is stated per entry. Images are copyrighted and live only in the scratchpad (list at the end). A video frame sweep was tried for Blue Archive; the one video found is a fan edit with a made-up heart counter, not the game UI, so it is dropped.

### Overview of the apps

| App | Bond at rest | Step up | Step down |
|---|---|---|---|
| AgentPet (macOS menu-bar pet for coding agents) | Hidden until right-click: a popover card with name, "Lv 13", stage badge "Scout", hunger bar, XP bar | None described; level-ups feed achievements | None described |
| petdex-cc (Claude Code desktop pet) | A small level badge ("Lv tag + color") on the pet window; level effect on the sprite | Speech bubble "Level up! Kernel!" plus a new glow, aura or particle effect | None described |
| Hermes Agent pets | No bond. Pet shows agent state; hearts flash when the user writes "thank you" or "<3" | n/a | n/a |
| Replika | XP level and relationship status, behind a tap on her name (help center); not visible in the 2026 store screenshots | Coins on level-up; no staging described | None found |
| Kindroid, Nomi, Character.AI, Tolan | No relationship meter found in store screenshots or help pages | Tolan: a "New insight unlocked!" pill (not a bond) | n/a |
| Grok companion Ani | Five affection levels; "an intimacy meter will sometimes appear on the right side of the screen" | Heart particles at level 5, more voice lines; no notification described | Not found |
| Finch | Per-friend "Goal Buddies" rows; no pet bond meter found | Full-width bottom sheet with confetti: "You & Sam are now Goal Buddies!" | n/a |
| Duolingo | Friend Streak list: flame plus day count per friend, grey when not done today | Milestone: Duo changes into a phoenix on a full-screen card with Share and Continue | A streak that lapses goes grey; a Nudge button appears |
| iOS Live Activities (Apple HIG) | Compact view about 52 x 37 pt | Alerts expand the Dynamic Island; animations last at most 2 s | n/a |

### A1. AgentPet (macOS pet that lives with Claude Code and Codex)

1. **At rest.** The pet is a small sprite on the desktop. Nothing about level is on screen until the user right-clicks it: "right-click the pet for a game-style card, level, XP, hunger, a 7-day burn chart" (https://github.com/ntd4996/agentpet, raw README https://raw.githubusercontent.com/ntd4996/agentpet/main/README.md). Image viewed, https://github.com/ntd4996/agentpet/raw/main/assets/screenshot-hud.png (README shows it at width 300): the pet stands on top of a dark popover; a dark pill above its head reads "agentpet", a short message and "Waiting 1m"; the card shows the name "VibeCoder", "Lv 13", a small badge, the stage "Scout", "Full" with a green hunger bar, an XP bar "131 / 1,680 XP 8%" with "≈ 7.7M tokens to Lv 14", four stat tiles, a 7-day burn chart, two limit bars, and Settings, Updates and Quit. Second image, https://github.com/ntd4996/agentpet/raw/main/assets/screenshot-care.png: the same "Companion" card in the Settings window, "Lv 12", the stage badge and one XP bar.
2. **Step up.** No staged moment is described. Level-ups are only an achievement trigger: "14 achievements from real milestones: first session, level-ups, token burns" and a pet "evolves through five stages: Hatchling → Companion → Scout → Hero → Legend" (README above).
3. **Step down.** None described. Hunger is a separate bar.
4. **What it gives.** A stage name and a badge. The level is earned from the agent's work (tokens burnt, sessions finished), not from talking to the pet. The XP is per pet: "Every pet keeps its own level."
5. **Image evidence.** Saved as agentpet-screenshot-hud.png and agentpet-screenshot-care.png (see the list). A demo GIF in the README was swept frame by frame and shows no level-up, so no step-up image exists.

### A2. petdex-cc (desktop pet for Claude Code, built on the petdex gallery)

1. **At rest.** The pet window is "transparent, always-on-top" with a "level badge: Lv tag + color" and a real-time token badge (README architecture block, https://github.com/devnomad-byte/petdex-cc/blob/main/README.md, raw https://raw.githubusercontent.com/devnomad-byte/petdex-cc/main/README.md). Eight levels, Byte, Process, Thread, Module, Kernel, Neural, Quantum, Singularity, from 0 to 10,000 events; each level adds a sprite effect: breathing glow, rotating aura ring, floating light particles, particle storm, energy field, golden halo.
2. **Step up.** The event table gives the level-up row: pet animation stays in its current state, the bubble says "Level up! Kernel!" and "all effects activate". An AI-written line is also possible: the `level_up` scene returns for example "升级啦！太厉害了！", and "level-ups bypass" the 2-minute cooldown between AI calls; without an API key there are 4 preset level-up lines. Bubbles auto-dismiss at "3s / 8s" (README). This is the closest precedent for "the client fires, the model words it": the level-up is client-detected and the line is model-generated or a preset.
3. **Step down.** None described; levels count cumulative events.
4. **Image evidence.** The README GIF (https://raw.githubusercontent.com/devnomad-byte/petdex-cc/main/boba.gif) was swept at 1 frame a second over 38 s: it shows the otter beside a terminal and small input pop-ups, no badge and no level-up, so no image is kept.

### A3. Hermes Agent pets (the user's own agent app, via the petdex gallery)

1. **At rest.** Off by default, `display.pet`. The pet shows the agent state: `idle` ("Nothing happening"), `run`, `review`, `wave` ("A turn finished cleanly"), `jump` ("A plan finished"), `failed`, `waiting`. Default `scale` 0.33, clamped 0.1 to 3.0; shift-click pops it into a transparent always-on-top window (https://hermes-agent.nousresearch.com/docs/user-guide/features/pets). Decrypt adds that in the pop-out the pet "shows a speech bubble, 'working…', 'thinking…', 'your turn', and a mail icon when a task finishes while you're away" and that pets "have no effect on prompt caching, tokens, or the agent's behavior" (https://decrypt.co/372026/your-hermes-agent-now-pet, 2026-06-25).
2. **Bond.** None. The docs mention only "vibe reactions" that answer affectionate or grateful messages such as "thank you" or "<3" with hearts or a heart flash; they "don't track progress or affinity" (docs page above).
3. **Image viewed**, https://cdn.decrypt.co/wp-content/uploads/2026/06/Captura-de-pantalla-2026-06-24-a-las-16.42.07.png: a terminal window with the Hermes reply, and a pet drawn in low-resolution half-block pixels at the lower right, above the input line, about as tall as nine lines of the terminal text. It shows size and position only; no bond. Saved as hermes-pet-terminal-decrypt.png.
4. **Why it matters.** This is the surface YUI's users already have: a small corner presence whose changes are reactions to events, with no number. A Relation row would be the first persistent value.

### A4. AI companion apps (Replika, Kindroid, Nomi, Character.AI, Tolan, Pickle, Grok Ani)

1. **Replika.** "The Relationship option will appear just below your XP (level)", reached by tapping her name on the Home screen; the options are Friend, Romantic partner, Sister/Brother, Mentor, and "Additional relationship options beyond 'friend' ... are unlocked starting with a Replika Pro subscription" (https://help.replika.com/hc/en-us/articles/360046490131-How-do-I-change-my-relationship-status). XP comes from chatting, "There are no daily limits"; levels change what the AI knows ("Between Levels 10 and 30 ... By Level 30 ... Around Level 50 ...") (https://help.replika.com/hc/en-us/articles/360055809432-What-is-XP-and-how-does-it-work). Image viewed, five 2026 App Store screenshots (https://apps.apple.com/us/app/replika-virtual-ai-friend/id1158555867): chat with her figure behind, her name "Aurora >" at the top left, a voice-call screen. No level or status is visible; the bond sits one tap behind her name. The status is a user-set tone for the chat, not an earned value, and it is partly pay-gated. Saved as replika-appstore-no-bond-display.png.
2. **Kindroid and Nomi.** Store screenshots (https://apps.apple.com/us/app/kindroid/id6451038161, https://apps.apple.com/us/app/id6450270929) were viewed: calls, selfies, group chats, memory. No level, hearts or status. Nomi describes the bond only in prose: "Every conversation adds a layer to this growing bond." Saved as kindroid-appstore-no-bond-display.png and nomi-appstore-no-bond-display.png.
3. **Character.AI.** Store screenshots (https://apps.apple.com/us/app/character-ai-ai-chat-games/id1671705818) show no relationship value. The one meter is a Memory page with a "Memory Usage 65% left" segmented bar, so a small bar for a hidden quantity exists in this product class. Saved as characterai-appstore-memory-bar-no-bond.png.
4. **Tolan.** tolans.com says the character is made "without pretending to be human" and sells emotional support, not a relationship track (https://tolans.com). Store screenshots (https://apps.apple.com/us/app/tolan-alien-best-friend/id6477549878) show speech bubbles beside the character during voice mode and, on another slide, a "New insight unlocked!" gray pill at the top of a dark screen above a glowing star card with a Share button. That is a quiet one-line unlock label, but it is a full-screen card and it is about the user, not the bond. No bond meter found. Saved as tolan-new-insight-unlocked.png.
5. **Pickle (Critter).** The site says "Where AI and people become true friends" and credits the Critter character "© Blender Studio · CC BY 4.0" (https://pickle.com). The page, viewed as a screenshot, is a gallery of colored blob characters and shows no bond display. Not kept as an image.
6. **Grok companion Ani.** "Ani has an intimacy level, and during conversations, an intimacy meter will sometimes appear on the right side of the screen" (https://gigazine.net/gsc_news/en/20250715-grok-app-companion). A review lists five levels, "Heart particle animations during conversations" and "exclusive voice lines" at level 5, and no level-up notification (https://aicompanionguides.com/blog/grok-ani-review/; a blog, not xAI). It is for "SuperGrok subscribers" (the DogeDesigner/Dogan Ural post embedded in Gigazine, https://x.com/doganuraldesign/status/1944749965944738023). Thresholds disagree between sources, and the best-known unlock is sexual, so this is the clearest example of a gamey, pay-gated bond to avoid. No image of the meter was obtained: the embedded post I opened showed a model frame without a meter, so nothing is kept.
7. **Zeta** has no built-in stat (section 14). **Talkie**: its App Store page did not load in the browser and a search found no description of an intimacy or level display, so nothing is claimed.

### A5. Finch and Duolingo (mascot apps kept open daily)

1. **Finch.** The App Store listing: "Complete quick self-care exercises to grow your pet, earn rewards" (https://apps.apple.com/us/app/finch-self-care-pet/id1528595748). No bond or friendship meter between user and pet was found; the growth value is energy and goals. The one bond-like step is between two users: "You & Sam are now Goal Buddies!" Image viewed (store slide 5): a dark screen with a mailbox, falling confetti, two birds with pom-poms, then a white bottom sheet with a close X, the headline, a line "Encourage Sam to complete their 'Drink water' goal today!" and a purple "Send encouragement" button. Staging is confetti plus cheering characters plus a dismissible sheet; no sound or duration is documented. Saved as finch-goal-buddies-celebration.jpg.
2. **Duolingo, at rest.** "Tap on the streak flame at the top of your home page to check the status of your streaks"; shared streaks with up to five friends (https://blog.duolingo.com/friend-streak/, 2024-08-05). Image viewed (https://storage.ghost.io/c/7a/33/7a33d0f4-927d-4fe8-a6bf-96131b5e76d4/content/images/size/w1600/2024/07/friend-streak-screen-drawer.png): left phone, an orange header with Duo, a friend and a flame, then rows "amo 170", "Fati 100", "Lily 88": avatar, name, flame and day count, orange when active and grey when not, plus "Request pending" and "Invite a friend". Right phone, "Friend Streaks extended!" with Duo and Lily and two highlighted rows; a faded row "Briana 23" carries a NUDGE button. So a lapsed bond is shown by color and an invitation to act, not a penalty message. Saved as duolingo-friend-streak-drawer.png.
3. **Duolingo, step up.** Milestone days were redesigned so that "Duo himself physically changed": the old art was Duo holding number balloons; the new one is a phoenix Duo with an animation, and "more people are keeping their streaks alive, celebrating their milestones" (https://blog.duolingo.com/streak-milestone-design-animation, 2022-01-21). Image viewed (the blog's exploratory designs): three variants of a "365 day streak!" card with the owl as a winged phoenix, "Congrats on using Duolingo for a whole year!", a blue SHARE button and CONTINUE. These are concept sketches, not the shipped screen, and the staged card is full-screen and blocking, with a share button. Saved as duolingo-phoenix-duo-designs.jpg.

### A6. iOS Live Activities (how a system treats a small glanceable status with a character-sized budget)

Primary source: https://developer.apple.com/design/human-interface-guidelines/live-activities.md (read 2026-11-30).

1. Size: compact views are 62.33 x 36.67 pt on a 430 pt wide screen and 52.33 x 36.67 pt on a 393 pt one; the limited-width form fits "a 28pt-diameter circle", "Use a short abbreviation or graphic representation".
2. Motion: "Live Activities use system and custom animations with a maximum duration of two seconds."
3. Restraint: "Update a Live Activity only when new content is available." "Alert people only for essential updates that require their attention ... avoid alerting people too often or with updates that aren't crucial." "Don't add elements to your app that draw attention to the Dynamic Island." "make it easy for people to turn them off."
4. Alerts expand the compact view: "Alerts also show the expanded presentation in the Dynamic Island or a banner".

No character or bond content is involved; this is the platform's rule for how much a glance may ask. No image kept.

### Patterns across Part A

1. **A bond or level value is either hidden behind one gesture or absent.** AgentPet: right-click (A1). Replika: tap her name (A4). Hermes pets: no value (A3). Kindroid, Nomi, Tolan and Character.AI: no meter in their store art (A4). None shows a number permanently beside the character.
2. **When a value is shown, it is a name plus a small bar or badge, not a raw score.** AgentPet shows "Lv 13", a stage name and an XP bar (A1); petdex-cc shows a "Lv tag + color" badge (A2); Duolingo shows a flame and a day count per friend (A5).
3. **The step up that talks is a short bubble, and the model words it.** petdex-cc's "Level up!" bubble with an AI or preset line that bypasses the cooldown (A2); Hermes' bubbles "working…", "your turn" (A3). Auto-dismiss is 3 s or 8 s in petdex-cc.
4. **A step up changes the character itself, not only a label.** petdex-cc adds a glow, aura or halo to the sprite (A2); Duolingo turned Duo into a phoenix (A5); Ani adds heart particles (A4). Each needs a sprite or a particle layer, which fits YUI's Band groups and body clips.
5. **Mobile apps stage a step up as a full-screen or sheet moment, desktop pets stage it in place.** Finch's sheet and Tolan's star card and Duolingo's card all take over the screen and have a button (A4, A5); AgentPet and petdex-cc keep it on the pet (A1, A2). Apple's rule caps motion at 2 s and alerts for essential updates only (A6).
6. **A lapse is shown by color and an invitation, not a penalty.** Duolingo's greyed row with Nudge (A5). No app in this part stages a step down with sound or a message.
7. **Pay gates and sexual unlocks cluster on companion bonds.** Replika's extra statuses need Pro (A4); Ani needs SuperGrok and its best-known level unlock is sexual (A4). Agent pets are free and cosmetic (A3).

### Synthesis for YUI

Menu row (top of the right-click Character menu), each tied to the references that show it:

1. **One row: the Band word, a 5-segment glyph tinted by Band, and nothing numeric.** Why: AgentPet's right-click card puts a stage word and bar in one place the user opens on demand (A1); petdex-cc uses "Lv tag + color" (A2); Replika and Duolingo show a status word or a flame and count per bond (A4, A5). The Band name replaces "Lv 13"; the −20..20 value stays hidden, as Replika's levels do not appear until the user taps her name. Tint the five segments cold to warm so hostile and cold read as colors, not an empty bar (Tokimeki's faces and Stardew's circle colors, Part B sections 3 and 11).
2. **Keep it a read-only row at the top, with no hunger-like second bar and no XP-to-next line.** AgentPet's card holds hunger, XP, a burn chart and limits (A1); that is a dashboard. YUI's row answers one question, how she feels about me. Duolingo and AgentPet both show distance to the next step; YUI's Relation can fall, so a progress-to-next line would promise something it cannot keep.
3. **Show a low Band as a Band, in the same row, with no warning copy.** Duolingo greys a lapsed bond and offers Nudge (A5); no app here punishes. Hostile and cold get their own word and tint, as the existing Tokimeki face scale does.

Relation shift moment beside her:

4. **A small glyph chip plus an optional speech bubble, auto-dismiss in 3 to 8 s, no sound, no modal.** Why: petdex-cc's level-up is a bubble on the pet with 3 s or 8 s auto-dismiss (A2), Hermes' pet uses bubbles for state (A3), and Apple caps motion at 2 s and says alert only for essential updates (A6). The chip shows old Band to new Band (Gakuen Idolmaster's "7 → 8" and Persona 5's brief stars, Part B sections 6 and 2). Run the effect on the sprite for up to 2 s, then leave the chip for the rest.
5. **She gets the turn, and the backend words it.** petdex-cc sends a `level_up` scene that skips its 2-minute AI cooldown and falls back to 4 preset lines (A2). YUI keeps the first half: the shift turn is fired at once but still held by Rest and Focus (issue 2190, decision 3). It must drop the second half: the client writes no preset line, so if the backend sends nothing or `[SILENT]`, the chip alone shows.
6. **Show the shift on her body for one beat, using the Band group's clips.** Duolingo changed Duo himself (A5), petdex-cc adds a glow or aura (A2), Ani adds hearts at the top level (A4). A reaction clip or a short particle layer from the new Band group (closer, as today, distant) says it without text. Down shifts use the same chip with the cold tint and the distant clip, no confetti.

Avoid in an agent app:

- **Attention-stealing.** Full-screen cards with Share and Continue (Duolingo milestone, Tolan insight, Finch sheet; A4, A5); a Dynamic Island style alert for a non-essential update (A6). Shifts are rare by design (growth speed stays as is, issue 2190, decision 5); the chip must not block input or take focus.
- **Gamey.** XP-to-next, hunger, streak counts, achievement badges, a leaderboard (AgentPet; A1) and per-level costume unlocks (Ani; A4). Decrypt reports that Nous Research "specifies clearly that pets have no effect on prompt caching, tokens, or the agent's behavior" (A3), which is the tone users of an agent accept.
- **Pay-gated.** Replika's statuses and Ani's companions sit behind subscriptions (A4); the Relation must show free and the same for every backend.
- **Sexual or dependency framing.** Ani's best-known unlock (A4) and Nomi's "feeling not just heard but truly valued and loved" copy (A4) tie the bond to intimacy; Tolan avoids "pretending to be human" (A4). The row says the Band; it does not promise love.

What was not obtained: any image of a Replika profile with level and status (only help-center text); any petdex-cc level badge or level-up frame; any Ani meter frame; any bond display for Pickle, Kindroid, Nomi, Character.AI or Talkie. These are reported as not found, not as absent.

---

# Part B. Game references (first and second passes)

## 1. Blue Archive (Affection / 絆ランク) and Memorial Lobby

1. **At rest.** The level is a number in the student's MomoTalk profile. "Affection can be checked by clicking on the 'MomoTalk' smartphone icon on your home screen." (https://bluearchive.wiki/wiki/Affection). The cap depends on rarity: "maximum level is further upgraded to 100 at 5-star rarity" (same page).
2. **Step up.**
   - Message: 「カフェやスケジュールで絆ランクが上がるとモモトークで対象のキャラからメッセージが飛んできます。」 ("When the bond rank rises from the Cafe or the Schedule, the student sends a message in MomoTalk.") https://gamerch.com/bluearchive/222828
   - Voice: each student has "Relationship_Up" voice lines of 6–8 s; for Yuuka, "Relationship_Up_2 Duration: 6 seconds ... I can't calculate how I feel right now." https://bluearchive.wiki/wiki/Yuuka/audio
   - Story: following the MomoTalk exchange opens a Relationship Story, which gives Pyroxene and the Memorial Lobby: 「やり取りを進めると絆ストーリーが展開されるので、ストーリーを進めて青輝石とメモリアルロビーを入手しましょう」 ("as the exchange goes on, a bond story opens; play it to get Pyroxene and the Memorial Lobby") https://gamerch.com/bluearchive/222828
   - Memorial Lobby: "a student-specific animated background that replaces normal homescreen artwork. Memorial lobby is unlocked by reaching a specific Affection level with a student and reading through the related MomoTalk event." It has "three interactions for petting, following your cursor with her eyes, and tapping her to play specific lines." https://bluearchive.wiki/wiki/Memorial_Lobby
   - Stats: "Characters receive small stat bonuses for every Affection level achieved up to 50" https://bluearchive.wiki/wiki/Affection
   - Raising it: "Tapping on an already owned student will raise their Affection level slightly (refreshes every 3 hours)." https://bluearchive.wiki/wiki/Cafe
   - No source describes the visuals, sound or length of the rank-up popup itself.
3. **Step down.** No source found for any decrease mechanic.
4. **Links.** https://bluearchive.wiki/wiki/Affection , https://bluearchive.wiki/wiki/Memorial_Lobby , https://bluearchive.wiki/wiki/Yuuka/audio . Memorial Lobby with the 2026 UI: https://static.wikitide.net/bluearchivewiki/c/cd/Memorial_Lobby_%282026%29.png . The official sites (https://bluearchive.nexon.com/ , https://bluearchive.jp/) render no readable text without JavaScript.

## 2. Persona 5 / Persona 5 Royal (Confidants)

1. **At rest.** "The Confidant menu also shows at which rank the next bonus unlocks and what that bonus does." https://www.gamedeveloper.com/design/same-but-different---comparing-the-social-link-system-in-persona-3-4-5 . It is reached from the pause menu: "If you navigate through the confidants section in the pause menu, you can actually see the next skill or perk" https://www.digitaltrends.com/gaming/persona-5-romance-confidants-guide-tips/
2. **Step up.**
   - During a hangout, ♪ notes show how much each reply raised affinity. When the reply crosses the next rank's threshold, 「大小の★星の数が顕著に多くなり、さらに効果音が一音追加されます（一瞬で消えるため見逃しやすく…）」 ("many more large and small stars appear and one note is added to the sound effect; it vanishes in an instant, so it is easy to miss") https://wikiwiki.jp/persona5r/allchart
   - The rank is raised in a rank-up event, a conversation with the character: 「コープ活動及びランクアップイベントを経て上がる仕組みだ。」 https://kamigame.jp/P5R/%E3%82%B3%E3%83%BC%E3%83%97/index.html
   - Rank-up screen (image viewed; captioned "Persona 5 Confidant Rank Up Screen" on the Game Developer page above). It is full-screen and has: the tarot card on the left; "CONFIDANT" and the name; "ARCANA" and the arcana name; one star per rank in a row; a large "RANK UP!"; and a "NEW ABILITY" panel with the ability name and a one-line effect. Image: https://eu-images.contentstack.com/v3/assets/blt740a130ae3c5d529/blt8e6771980e8f7fa4/650e89228f6191f225d58852/Persona_205_20Social_20Link.png/?width=1400&auto=webp&quality=80&disable=upscale
   - Unlocks: "Improving Confidant ranks with party members unlocks various abilities for use in combat." https://en.wikipedia.org/wiki/Persona_5 ; romance at rank 9: 「コープランクを9にすると告白イベントが発生し恋人になれる」 (kamigame, above).
3. **Step down.** None: "Since Persona 5 has no reversal or break of Confidants, players are freer to express themselves in dialog choices than in Persona 3 and 4." (Game Developer, above). Persona 3 had one: "Social Links can also reverse and break in Persona 3." (same page).
4. **Links.** As above. Non-official video of all rank-10 events: https://www.youtube.com/watch?v=oQuwSV99jcI (no timestamp found).

## 3. Tokimeki Memorial (original; 2025 remaster "forever with you Emotional")

1. **At rest.** There is no meter on screen. The player phones the friend Yoshio: 「女の子の状態は、好雄に電話で聞くと確認できる。」 ("You check a girl's state by asking Yoshio on the phone.") https://game.watch.impress.co.jp/docs/kikaku/1593642.html . The report screen (image viewed) is titled 《女の子からの評価》 ("the girls' opinion of you"). Its legend runs across seven face icons: blue blushing and grinning faces at one end, a neutral purple face in the middle, then pink frowning faces, and a red angry face at the other end. Each girl's name is followed by one face. Image: https://asset.watch.impress.co.jp/img/gmw/docs/1593/642/34.png (page: https://game.watch.impress.co.jp/img/gmw/docs/1593/642/html/34.png.html). There are 7 stages: "Hear the girls' reputation / opinion of you (7 stages)" https://en.wikipedia.org/wiki/Tokimeki_Memorial_(video_game)
2. **Step up.** No staged moment was found. A rise shows in what she does: 「相手の好感度が上がれば「一緒に帰ろう」と積極的に声をかけてくれるようになる」 ("once her affection rises, she starts asking you to walk home together") (Game Watch, above). Events are tied to affection: 「好感度が上がるとイベントが発生する」 https://ja.wikipedia.org/wiki/ときめきメモリアル . The goal is her confession under the legendary tree on graduation day (Game Watch, above).
3. **Step down (the bomb).** On the report, a bomb takes the place of her face: 「顔のマークが見えるうちはいいが、そこに爆弾も表示されるようになったら要注意。爆発させてしまうと、他の女の子の好感度も下がってしまう」 ("fine while you see a face mark, but watch out once a bomb shows there; if it explodes, the other girls' affection drops too") (Game Watch, above; the bomb is visible in image 34). A message warns about it: 「「変なうわさが流れている」というメッセージが出ることがある。」 ("a message saying 'a strange rumour is going around' can appear"), and 「この爆弾を一定時間放置すると、爆発して全ヒロインの好感度が減少する」 ("left too long, the bomb explodes and every heroine's affection drops") https://www.famitsu.com/article/202505/41535 . A hidden third value sits behind it: 「女の子の堪忍袋である"傷心度"」 ("'heartbreak', the girl's patience") (Game Watch).
4. **Links.** Official remaster site: https://www.konami.com/games/tokimeki/1r/ ; screenshots as above.

## 4. Cupid Parasite (otome)

1. **At rest.** Affection "can be checked under 'Love' from the pause menu." https://nookgaming.com/cupid-parasite-review/ ; "Players can also view the amount of rapport Lynette has developed with all of the suitors." https://www.rpgfan.com/review/cupid-parasite/ . No source describes the glyph.
2. **Step up.** "If a character likes your answer, you'll experience a Love Surge." "You can take the difficulty up a notch by turning off the Love Surge animations in the menu." https://www.nintendo.com/us/store/products/cupid-parasite-switch/ ; the choice "causes animated hearts to appear" (nookgaming, above). Unlock: "A specific Love Level is required to unlock a route's Best Ending!" https://ifi.games/game/cupid-parasite/
3. **Step down.** No source found for any decrease mechanic.
4. **Links.** Nintendo store page above (screenshot carousel).

## 5. Uma Musume Pretty Derby (support bond gauge, 絆ゲージ)

1. **At rest.** 「キャラのアイコン下に、絆ゲージが表示されており、ゲージの色である程度の値を確認できる。絆ゲージの色は数値によって4段階に変化し、ゲージには全体の5分の1ごとに目盛りもついている。」 ("A bond gauge sits under the character's icon, and its colour gives a rough value. The colour changes in four stages, and the gauge has a tick at every fifth.") Stages: blue 0–59, green 60–79, orange 80–99, yellow (MAX) 100; at 100 「MAXの文字が表記される」 ("the word MAX is shown"). https://kamigame.jp/umamusume/page/147315202046567206.html . The images (viewed) show a round portrait about 90 px across, with a five-segment bar under it: https://umamusu.wiki/w/images/3/35/Support_card_gauge.png , https://lh3.googleusercontent.com/z5vQMZuFArh7g-hD_8u4zJAiZsO4nivgaCpmSH8S4O9U_dy0hmFNeUbRWv3ymFf3LvT6ML4QZU798yt0f15LV5I5U3kve_lW-PM26fuu7eSkKg
2. **Step up.**
   - At orange (80, the fourth tick), Friendship Training unlocks: 「絆ゲージ80は色だと緑の次であるオレンジ、ゲージの区切りだと4ゲージ目で表される」 ("80 shows as orange, the colour after green, and as the fourth segment") https://kamigame.jp/umamusume/page/149493615532457367.html
   - When it is ready, the icon glows: "rainbow mode (shown by a rainbow aura around the icon and training button" https://umamusu.wiki/Game:Stat_Training ; image: https://umamusu.wiki/w/images/6/69/Rainbow_support_card.png
   - When it fires: 「発生のきっかけになったサポートメンバーのカットインが入り、獲得するステータスにボーナス値が付与されます」 ("a cut-in of the support member plays, and a bonus is added to the stats gained") https://gamerch.com/umamusume/225318
   - Friend-type cards: at green, 「イベントが発生し、一緒にお出かけができるようになる」 ("an event fires and you can go out together") (kamigame bond page, above).
3. **Step down.** Exists but is rare: 「稀にゲージが下がる選択肢も存在する」 ("rarely, a choice lowers the gauge") (kamigame bond page). Example: 「駿川たづなの絆ゲージ-5」 https://appmedia.jp/?p=6339715 . No source describes how a drop is shown.
4. **Links.** Official site https://umamusume.com/ ; official YouTube https://www.youtube.com/@umamusume_eng (no timestamped video found).

## 6. Gakuen Idolmaster (親愛度, affection level)

1. **At rest.** A heart mark on the idol-select screen: 「アイドルを選ぶ画面で、"親愛度"のハートマークをタップすればいい。」 ("tap the 'affection' heart mark on the idol-select screen") https://www.famitsu.com/article/202405/5676 . In the image (viewed), the label 親愛度 is followed by a small heart with "Lv6" inside it, under the idol's name. Image: https://cdn-ak.f.st-hatena.com/images/fotolife/i/isomuraya/20240519/20240519133815.jpg . Tapping it shows the next level's condition: 「このように次の親愛度の解放条件が表示されます」 https://fls.hatenablog.com/entry/2024/05/19/134155
2. **Step up.** The level-up overlay (image viewed, from the same blog) is large, rainbow-glowing text, 「親愛度LvUP」. Under it is a pastel gradient heart and "7 → 8", the old and new level, over a dimmed profile screen. Image: https://cdn-ak.f.st-hatena.com/images/fotolife/i/isomuraya/20240519/20240519161236.jpg . What it gives: 「親愛度を上げると、そのキャラクターとのコミュ（会話イベント）を見ることができます。」 ("raising it lets you see that character's commu, conversation events") https://game8.jp/gakuen-idolmaster/609573 ; level 9 meets one true-ending condition (https://gameranbu.jp/gakuenidolmaster/5bc679ae4604ff783127). No source describes sound or voice at the overlay.
3. **Step down.** No source found for any decrease mechanic.
4. **Links.** https://gakuen.idolmaster-official.jp/ ; https://www.youtube.com/@imas-official

## 7. Love Live! School Idol Festival ALL STARS (キズナLv, Bond Level)

Service ended: "All Stars' game service was shut down on June 30, 2023." https://en.wikipedia.org/wiki/Love_Live!_School_Idol_Festival_All_Stars

1. **At rest.** Bond level on each idol's Episodes page, with the Bond Board under it: 「【ホーム画面】→【エピソード】→【各アイドル】→画面右側キズナLv.下の【キズナボード】」 https://gamerch.com/lovelive-as/entry/164916 . One level per idol, not per card: 「各スクールアイドルにキズナLv.があり」 https://gamerch.com/lovelive-as/entry/122028
2. **Step up.** It is raised by clearing lives and by tapping the 3D idol on the home screen: 「②ホーム画面3Dアイドルをタップ(毎日:20ptを5回まで)」 ("tap the 3D idol on the home screen, 20 pt up to 5 times a day") (gamerch 122028). Each level gives a mix of rewards: "| 5 | Ai Memories x5 | Voice Line<br>Bond Board<br>Bond Episode 3" https://suyo.be/sifas/wiki/gameplay/bond-level-rewards/ai . No source describes the level-up screen.
3. **Step down.** No source found for any decrease mechanic.
4. **Links.** As above. No visuals found.

## 8. Genshin Impact (Friendship Level)

1. **At rest.** 「キャラクターのステータス画面でいつでも確認できます。」 ("visible on the character status screen at any time") https://gamerch.com/genshinwiki/848753 ; "The friendship bar or meter is found at the lower right portion of the screen." https://gamewith.net/genshin-impact/article/show/22645 . In the image (viewed), the Attributes panel has one row reading "Friendship" with the number 10 on the right and a thin bar under it, below the stats and the "Details" button. Image: https://media.distractify.com/brand-img/9mWyLsznq/0x0/genshin-impact-friendship-levels-1654195994892.jpg . Max level 10: https://screenrant.com/genshin-impact-max-friendship-level-rewards-companionship-exp/
2. **Step up.** "There are 10 levels of Friendship to unlock, each one giving a different reward, with level 10 being the highest and awarding the namecard." https://gamerant.com/genshin-impact-raise-friendship-level/ . Voice lines unlock: 「各キャラのセリフがボイス付きで聞けるようになります。」 (gamerch, above). No source describes a popup, sound or voice at the moment of level-up.
3. **Step down.** No source found for any decrease mechanic.
4. **Links.** As above. No official page was readable (https://wiki.hoyolab.com renders no text without JavaScript).

## 9. Honkai: Star Rail, then Zenless Zone Zero (Agent Trust)

**Honkai: Star Rail** has no per-character bond: "Honkai Star Rail does not feature any kind of Bond or Friendship system." https://mobilematters.gg/gaming/romance-honkai-star-rail (2023; no later source found). The HoYoverse reference below is therefore Zenless Zone Zero.

1. **At rest.** 「上がった信頼度はビデオ屋の作業台→「協力者ファイル」から確認できます。」 ("check Trust at the video store workbench, in the Agent file") https://gamerch.com/zenless/entry/859997 . In the image (viewed; TheGamer watermark), the Agent's page has a horizontal track of four locked circle nodes joined by a line, the text "Meet the requirements to unlock a new Trust Event", and a "Trust Reward" button. Image: https://img.buffget.com/upload/20251217/compressed_1765962141837_oof67inx5_61822.jpg
2. **Step up.** An icon over her head announces the rank-up event, which is a fully voiced conversation: 「キャラの頭上に専用アイコンが表示されることで初めてイベントが出現します」 ("the event appears only once a dedicated icon shows above the character's head"); 「ランクアップイベント（フルボイス会話）も選択肢に関係なく進められる」 ("the rank-up event, a fully voiced conversation, goes ahead whatever you choose") https://games.appmatch.jp/gamewiki/zenlesszonezero/179034930613909994/ . The top rank gives a dynamic wallpaper that can be set as the home screen: 「信頼ランク到達時のエージェント壁紙は、スクリーンカスタマイズで待受画面に設定できる」 (same page); "Completing this quest will unlock the dynamic wallpaper for Jane." https://www.highgroundgaming.com/?p=137437
3. **Step down.** The sources disagree. 「選択肢によっては信頼度がマイナスになることがあります。」 ("some choices make Trust go down") (gamerch, above). Appmatch says only street events move it either way, and invitations never lower it: 「お誘いイベントはどの選択肢を選んでも信頼度が下がらず」. For Jane, "Jane's responses never decrease her Trust in you." (highgroundgaming). No source describes how a drop is shown.
4. **Links.** As above. The official news page https://zenless.hoyoverse.com/en-us/news renders no text without JavaScript.

## 10. Fire Emblem: Three Houses (supports)

1. **At rest.** Letter ranks C, C+, B, B+, A, A+, S: "features C+, B+, and A+ supports" https://fireemblemwiki.org/wiki/Support ; a pending rank is "indicated in game by a little arrow marker above the affected support level." https://www.fe3h.com/support_points
2. **Step up.** Each rank is a support conversation: "they will unlock a support conversation along with the next support level" and "Units who have a pending support conversation will not gain any support points until their conversation has been viewed." (fe3h.com). For the protagonist, "you have to physically seek out the dialogue box icon on the map to initiate the support conversation." https://www.rpgsite.net/feature/8759-fire-emblem-three-houses-dialogue-choices-consequences-and-support-guide-walkthrough . The S rank gives "a scene with this character right before the credits." (rpgsite). No source describes a rank-up banner or sound.
3. **Step down.** Points can drop: "responding in a way they dislike provides −5 points" (fireemblemwiki). No source shows a rank being lost.
4. **Links.** As above.

## 11. Stardew Valley (friendship hearts)

1. **At rest.** "Each villager has a friendship score represented by a ten-heart meter ... All heart meters can be viewed on the social tab of the game menu." In dialogue, "a circle will appear next to their portrait. Its color will depend on the number of hearts ... Blue denotes 0-1 hearts, green for 2-3, yellow for 4-5, red for 6-7, purple for 8-9, and at 10-14 hearts a purple star will appear. Hovering the mouse over the circle will display the number of hearts out of 10" https://stardewvalleywiki.com/Friendship (official wiki). Images: https://stardewvalleywiki.com/mediawiki/images/en/c/c9/FriendshipDots.png (the six circle colours, viewed); social tab with heart rows, gift icon and two gift checkboxes per villager (viewed): https://static0.gamerantimages.com/wordpress/wp-content/uploads/2021/08/social-tabpng.jpg
2. **Step up.** "As friendships deepen, the villagers' dialogue lines become more friendly, cut-scenes called heart events occur, villagers are more likely to send gifts in the mail" (official wiki, above). On a loved gift, "a heart icon appears above their heads." https://holdtoreset.com/stardew-valley-npc-gifts-loves-list/ . No source describes a notification when a heart fills.
3. **Step down.** "Each day, not talking to a villager will slightly decrease their friendship unless their heart meter is full." The rate is −2 a day before dating, −10 after a bouquet and −20 for a spouse. Disliked and hated gifts take −20 and −40, and "Breaking up with them will instantly lower the relationship meter to 5 hearts" (official wiki). No source describes a notification for a drop.
4. **Links.** Official wiki above; Steam https://store.steampowered.com/app/413150/Stardew_Valley/

## 12. Desktop Mate (infiniteloop)

1. **At rest.** No bond stat. The Steam page lists the interactions and none of them is a bond: "they sit on your windows, play with your mouse cursor, and respond to head pats." https://store.steampowered.com/app/3301060/Desktop_Mate/ (read in the browser; the Japanese page and the official site have no 好感度, 親密度 or 絆 either: https://store.steampowered.com/app/3301060/Desktop_Mate/?l=japanese , https://www.infiniteloop.co.jp/desktopmate/).
2. **Touch.** "Characters play voice lines in various scenes! With voices for clicks, head pats, and other interactions, it feels as if they're really there." "Characters react to your mouse cursor by chasing and playing with it." (Steam page). The menu opens with a right click on the character: 「キャラクターにマウスカーソルを合わせて右クリック(副ボタン)でメニューを表示」 (official site).
3. **Step down.** n/a (no bond stat).
4. **Links.** As above.

## 13. VPet-Simulator (open-source desktop pet, Steam 1920960)

1. **At rest.** The Steam page lists "touch the head & Body" as an animation and has no likability text (https://store.steampowered.com/app/1920960/VPet/). Likability lives in the code. The main stats panel has no likability row (https://raw.githubusercontent.com/LorisYounger/VPet/main/VPet-Simulator.Core/Display/ToolBar.xaml). A separate character panel says 対你的好感度是 ("its likability toward you is"), followed by a glyph string and a rank image (https://raw.githubusercontent.com/LorisYounger/VPet/main/VPet-Simulator.Windows/WinDesign/winCharacterPanel.xaml).
2. **Step up.** No staging: no sound, animation or speech is tied to it. Likability rises over time while mood stays at 90% or more of its maximum (`if (Core.Save!.Feeling >= Core.Save!.FeelingMax * 0.90)`, https://raw.githubusercontent.com/LorisYounger/VPet/main/VPet-Simulator.Core/Display/MainLogic.cs). Two bands, at 40 and 80, change behaviour: `double realfel = .90 - (Likability >= 80 ? .20 : (Likability >= 40 ? .10 : 0));` makes the happy state easier to reach (https://raw.githubusercontent.com/LorisYounger/VPet/main/VPet-Simulator.Core/Handle/GameSave.cs). A head pat raises mood, not likability (MainLogic.cs).
3. **Step down.** It drops with no staging: `else if (Core.Save!.Feeling <= 25)` leads to `Core.Save!.Likability -= TimePass;` (MainLogic.cs).
4. **Links.** https://github.com/LorisYounger/VPet ; head-pat animation: https://github.com/LorisYounger/VPet/raw/main/README.assets/ss0.gif

## 14. Zeta (Scatter Lab)

1. **At rest.** No built-in affection stat was found: https://zeta-ai.io has no 호감도, 관계, 친밀도 or 레벨 text, and its navigation is Home, Ranking, Create, Chat and My Page. Creators write a stat into the plot's prompt instead. One plot requires a tag "[(red heart emoji) : {0}]" at the end of each reply and defines bands such as "애교 가득해짐" ("full of charm", 801–1000) (https://zeta-ai.io/ko/plots/14e7f987-2dcd-45af-8ea7-ea222cb55258/profile). Another plot sets the scene as "이지율의 머리위에 0/100이라고 써있었다." ("0/100 was written above Lee Ji-yul's head.") (https://zeta-ai.io/ko/plots/7f9d80a9-0223-4cb0-aa1f-7f1912e177be/profile).
2. **Step up / 3. Step down.** Only as text the model writes, by the creator's rules: "호감도는 이지율의 마음이 두근거리거나, 친해지면 오른다." ("affection rises when her heart flutters or you grow closer.") (second plot, above). The app itself has no staging.
4. **Links.** As above. The App Store and Google Play pages did not load.

## 15. Replika

1. **At rest.** "The Relationship option will appear just below your XP (level)." The relationship status is Friend, Romantic partner, Sister/Brother or Mentor. https://help.replika.com/api/v2/help_center/en-us/articles/360046490131.json (help-center article; the HTML page returns 403). XP: "You earn XP simply by chatting — the more you talk, the more XP you gain!" https://help.replika.com/api/v2/help_center/en-us/articles/360055809432.json
2. **Step up.** "Every time you level up with your Replika, you earn coins." https://help.replika.com/api/v2/help_center/en-us/articles/360054858411.json . No source describes a sound, animation or speech at level-up.
3. **Step down.** No source found for any decrease mechanic. The status is a setting the user changes by hand.
4. **Links.** Help center section https://help.replika.com/hc/en-us/sections/4410885445517-XP ; https://replika.com

## Dropped / unconfirmed

- Blue Archive: a pink heart icon with the rank inside on the student profile (search snippets only; the source pages returned 403).
- Persona 5, Blue Archive, Genshin, Gakuen Idolmaster, Uma Musume, ZZZ: the sound and length of the step-up moment. Only Persona 5's in-conversation sound cue has a source (section 2).
- Uma Musume trainer-trainee bond display: no source found.
- Tokimeki Memorial Girl's Side 4 and other modern otome games: the manual PDF is over 10 MB and was not read.

## Synthesis from the games (passes 1 and 2; superseded for YUI by "Synthesis for YUI" in Part A)

### (a) Patterns that recur

1. **A per-character level shown at rest as a small mark beside the name or portrait, inside a profile or list.** Genshin: one "Friendship 10" row with a thin bar (section 8). Gakuen Idolmaster: a heart with "Lv6" (section 6). Uma Musume: a 5-segment gauge under a 90 px portrait (section 5). Stardew: a row of hearts per villager (section 11). Blue Archive: the level number in the MomoTalk profile (section 1). Replika: the level with the relationship status under it (section 15).
2. **Colour or icon bands that compress a fine score into a few readable steps.** Uma Musume: 0–100 shown as 4 colours on a 5-tick gauge (section 5). Stardew: 0–14 hearts shown as 6 circle colours (section 11). Tokimeki: 7 faces running from a blue grin through neutral to a red angry face (section 3). VPet: bands at 40 and 80 that change behaviour (section 13). Tokimeki is the only reference whose scale reads as both liking and disliking, which is the shape of YUI's hostile-to-close Bands.
3. **A step up is announced with the old and new level, or with a "RANK UP" label, plus what it gave.** Gakuen Idolmaster: "親愛度LvUP" and "7 → 8" (section 6). Persona 5: "RANK UP!", a star per rank and "NEW ABILITY" (section 2). Smaller in-place cues: Persona 5's extra stars and added sound note that vanish in an instant (section 2), Cupid Parasite's Love Surge hearts (section 4), and Uma Musume's rainbow aura around the icon (section 5).
4. **The character speaks at the step, usually as a short follow-up rather than inside the banner.** Blue Archive: a MomoTalk message and 6–8 s "Relationship_Up" voice lines (section 1). Zenless Zone Zero: an icon above her head, then a voiced conversation (section 9). Persona 5: the rank-up event conversation (section 2). Fire Emblem: one support conversation per rank (section 10).
5. **What a step gives is mostly content about her.** Stories, voice lines, a namecard or wallpaper (sections 1, 6, 7, 8, 9). The Blue Archive Memorial Lobby is the one reward that is a new body: a home-screen character with petting, eye-follow and tap lines (section 1). In SIFAS, tapping the 3D idol on the home screen is itself an input that raises the bond (section 7).
6. **A step down is rare in modern gacha games and common in life sims and the classic galge.** None in Persona 5 (stated, section 2). None found for Blue Archive, Genshin or Gakuen Idolmaster (sections 1, 6, 8). Rare in Uma Musume (section 5) and disputed in ZZZ (section 9). Built in for Stardew, Tokimeki and VPet (sections 3, 11, 13). Only Tokimeki gives a drop a dedicated visual: a bomb icon in place of her face, plus a rumour message (section 3).
7. **Desktop companions do not stage a bond.** Desktop Mate has none; a head pat plays a voice line (section 12). VPet has a likability stat that moves both ways with no staging (section 13). Zeta has no built-in stat, but creators add one as text, a heart-emoji tag with a number or "0/100" above her head, which shows that users want to see it (section 14).

### (b) What fits a tiny always-on-top window and a small context-menu row

1. **Menu row: Band name plus a 5-segment glyph tinted by Band.** It has the same shape as the Uma Musume gauge (five segments, colour by stage, under a small portrait; section 5) and the Genshin single row with label, value and thin bar (section 8). The Gakuen Idolmaster heart with "Lv" shows a single compact mark beside a name also reads at small size (section 6).
2. **Show negative Bands as their own colours or faces, not as an empty gauge.** Tokimeki's seven faces, from grin to angry, on a per-character line (section 3) are the precedent for hostile and cold reading differently from neutral.
3. **Relation shift glyph beside her: brief and in place, showing old to new.** The Gakuen Idolmaster "7 → 8" with a heart (section 6), the Uma Musume rainbow aura around a small icon (section 5) and Persona 5's star burst that "vanishes in an instant" (section 2) are all small or short. Each states the change without a screen of its own.
4. **She gets a turn after the glyph, as in Blue Archive and ZZZ.** Blue Archive follows the rank-up with a MomoTalk message and a 6–8 s voice line (section 1). ZZZ puts an icon above her head before she speaks (section 9). This matches the issue 2190 decision: the client fires the turn, and the backend decides whether she speaks.
5. **A downward shift shown quietly in the same place.** The Tokimeki bomb replaces her face on the same line (section 3), and Stardew's circle simply changes colour (section 11). A downward glyph in the same spot as the upward one has precedent.
6. **Body reactions per Band group.** Blue Archive ties petting, eye-follow and tap lines to a lobby unlocked by affection (section 1). Desktop Mate's head pat and click voice lines (section 12) and VPet's head and body touch (section 13) show these reactions are the core of a desktop companion. VPet's 40/80 bands that change behaviour (section 13) are a desktop-pet precedent for Band groups.

### (c) What does not fit

1. **A full-screen rank-up splash** (Persona 5, section 2): too large for an always-on-top pet window. Its content (name, new level, what changed) fits; its size does not.
2. **Story scenes, lobbies and wallpapers as the reward** (Blue Archive, ZZZ, Fire Emblem, Gakuen Idolmaster; sections 1, 6, 9, 10): YUI has no scripted content. Its rewards are the body clips and the turn pace decided in issue 2190.
3. **Gameplay stat bonuses and currency** (Blue Archive stats, Persona 5 abilities, Uma Musume training, SIFAS Bond Board, Replika coins; sections 1, 2, 5, 7, 15): YUI has no stats to boost.
4. **Reading the bond only through a pause menu or a phone call to a friend** (Cupid Parasite, Tokimeki; sections 3, 4): issue 2190 already puts it in the Character menu row.
5. **Penalties that spread to other characters** (the Tokimeki bomb lowers every heroine; section 3): the Relation toward one user has no counterpart, and growth speed is fixed by issue 2190.
6. **Fine numbers at rest** (Blue Archive level up to 100, Replika XP; sections 1, 15): the references that work at small size show a few colour stages or segments (sections 5, 11), which fits the Band better than the raw −20..20 value.

## Screenshots saved (scratchpad, not committed)

Saved in the third pass (apps; same folder):

- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/agentpet-screenshot-hud.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/agentpet-screenshot-care.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/hermes-pet-terminal-decrypt.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/replika-appstore-no-bond-display.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/kindroid-appstore-no-bond-display.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/nomi-appstore-no-bond-display.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/characterai-appstore-memory-bar-no-bond.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/tolan-new-insight-unlocked.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/finch-goal-buddies-celebration.jpg
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/duolingo-friend-streak-drawer.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/duolingo-phoenix-duo-designs.jpg

Saved in the second pass:

- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/persona5-confidant-rankup-gamedeveloper.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/tokimeki-yoshio-bomb-34.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/tokimeki-yoshio-report-33.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/umamusume-support-card-gauge.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/umamusume-rainbow-support-card.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/umamusume-bond-gauge-colors-kamigame.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/gakumas-affection-heart-tap.jpg
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/gakumas-affection-lv8.jpg
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/genshin-friendship-lv10-distractify.jpg
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/zzz-trust-dm-tab-buffget.jpg
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/bluearchive-memorial-lobby-2026-ui.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/stardew-friendship-dots.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/stardew-seven-hearts.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/stardew-social-tab-gamerant.jpg
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/desktopmate-steam-store.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/vpet-headpat.gif

From the earlier passes (same folder, still present):

- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/bluearchive-affection-wiki.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/bluearchive-momotalk-relationship-reaction-t4m00.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/genshin-friendship-level-wiki.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/persona5-confidant-wiki-page.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/persona3reload-chihiro-reverse-video-t3m00.png
- /private/tmp/claude-501/-Users-nam-young-woo-Desktop-codes-waifu-2026-YUI/81465099-0837-4572-a442-23cf0042083e/scratchpad/relation-refs/tokimeki-high-affection-dialogue-t0m15.png

## Part C: text findings from the second pass's sub-agents

Gathered 2026-11-30; each line names its sources. Kept as text only.

- Persona 5: Confidant menu shows next-rank bonus; ♪ notes per reply, stars + one extra sound note when the threshold is crossed (wikiwiki.jp/persona5r/allchart); rank rises in a rank-up event scene; no reversal in P5 (gamedeveloper.com comparison); P3 links reverse/break.
- Tokimeki Memorial: no on-screen meter, phone Yoshio for a 7-stage face mark; rise shown by behaviour (accepts/asks dates, events); bomb icon + rumor message, explosion lowers all heroines (game.watch.impress.co.jp/docs/kikaku/1593642.html, famitsu 202505/41535).
- Cupid Parasite: "Love" screen in pause menu; Love Surge animated hearts on a liked answer, can be turned off (nintendo.com store page, nookgaming review).
- Fire Emblem Three Houses: ranks C..S with "+" arrow; each rank a support conversation; points stall until viewed; points can drop, ranks do not (fireemblemwiki, fe3h.com, rpgsite).
- Desktop Mate: no bond mechanic; head pat/click plays a voice line (Steam page).
- VPet: likability shown as heart glyphs on a rank card in the character panel; cap 90+Level*10; no staging when it changes; 40/80 ease happy mode (VPet GitHub source GameSave.cs, MainLogic.cs, winCharacterPanel.xaml).
- Zeta: no built-in affection; creators write it into prompts (e.g. "머리위에 0/100").
- Replika: relationship status below XP level; level-up gives coins; no decrease.
- Uma Musume: colour gauge under each support icon (blue/green/orange/yellow MAX); orange makes the training icon rainbow and triggers a friendship cut-in; event choices can lower it (kamigame, gamerch, appmedia).
- Gakuen Idolmaster: heart mark with an integer level on select/roster screens; levels unlock scenes (famitsu, game8).
- SIFAS: bond level per idol; tapping the home 3D idol gives points (5 a day); levels unlock episodes and voice (gamerch, suyo.be).
- Stardew Valley: 10 hearts per villager; heart icon above the head on a loved gift; heart events as cutscenes; decay -2/day (gamerant).
- Blue Archive: affection number in the student's MomoTalk profile, cap 20 (3★) to 100 (5★); step up plays a "Relationship Up" voice line (bluearchive.wiki/wiki/Yuuka/audio), then a MomoTalk message; stories, titles, Memorial Lobby (animated home background with petting and cursor-following eyes, bluearchive.wiki/wiki/Memorial_Lobby). No decrease.
- Genshin: friendship bar + level on the character screen (max 10); unlocks voice-overs, stories, photo expressions, namecard (gamerant). No level-up popup source; no decrease.
- Honkai Star Rail: no bond system (mobilematters.gg, 2023-07).
- Zenless Zone Zero: Agent Trust as a named rank with a bar in the Agent's file (Familiar, Friendly, Close, Trusted); each rank-up a fully voiced conversation flagged by an icon over the Agent's head; Lv4 unlocks a dynamic wallpaper; sources conflict on decreases (gamerch, buffget, appmatch, highgroundgaming).
