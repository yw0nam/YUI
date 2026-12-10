---
name: yui-profile-build
description: "YUI: build an agent profile from a character card when the character must run as the brain itself, not as a card sent each turn. Reads the card, writes SOUL.md and a tastes skill, places them on the backend agent, and checks two turns."
license: PolyForm-Noncommercial-1.0.0
---

# yui-profile-build

On the push transport YUI sends no card, so the backend agent carries the persona itself. This skill turns one character card into an agent profile: a persona file `SOUL.md` and one tastes skill. The agent profile is the agent's own home, placed in step 4.

One card in, one agent profile out. The card is the only source; do not study a canon, a wiki or the character's other appearances.

## 1. Read the card

The input is a chara_card_v2 JSON: a card `.json` file, or `card.json` inside a `.yui` character file. A `.yui` file is a zip; read its card with:

```bash
unzip -p <file>.yui card.json
```

A PNG card or pasted card text is not read: ask for the `.json` or the `.yui` file.

The card's fields sit under `data` when the JSON carries `spec` and `spec_version`; a plain card holds them at the top level. Read `name`, `description`, `personality`, `scenario`, `system_prompt` and `post_history_instructions`. The language is the one the card's text is written in. `first_mes`, `alternate_greetings` and `mes_example` are not carried. `extensions` holds the app's own data and is not carried.

Write down:

- `id`: the lowercase slug of `name`, using letters, digits and hyphens. For a name not written in Latin letters, use its common romanisation or the Latin spelling the card gives (`ユイ` → `yui`).
- the name and the card's language.
- the user's name: the one the request gives. With none, `{{user}}` becomes the fallback word everywhere, and the sentence "she calls the user by the name the user gives" stays. The fallback word is `User` for English, `ユーザー` for Japanese, `사용자` for Korean; for another language, translate `User`.

List every instruction in `system_prompt` and `post_history_instructions` for step 2.

Done when the id, the name, the language and the user's name or fallback word are written down, and every instruction in the two prompt fields is on the list.

## 2. Split the card into the persona and the tastes

`SOUL.md` is in front of the character every turn; a skill is read only when its pointer fires. Each setting from step 1 goes to exactly one of two homes:

| Home | Holds |
|---|---|
| `SOUL.md` | the core: identity, origin, the relationship, motive, personality, speech, values, what hurts, the daily rhythm, everyday reactions to the user and the screen, the roles YUI hands her, the start of a conversation, and what the card states about her memory |
| `<id>-tastes` | the details of each taste: clothes, food, places, music, games, films and the rest the card lists |

`SOUL.md` is written in the card's language and in the character's first person. The tastes skill is written in English, addressing the character as "you".

- Resolve `{{char}}` and `{{user}}` everywhere. Put the user's name in the first section.
- Write nothing the card does not state, with three stated exceptions: the one sentence of Where I am when the card is silent (she lives on the user's desktop as a body on the screen), the backstage-check sentence of How a conversation starts, and the Skills section.
- Give the character no job title such as secretary or assistant.
- Write each trait as what she does, and when. An adjective with no behaviour behind it takes its behaviour from the card, or is left out.
- State behaviour as what she does, not as what she holds back from.
- Keep one key word at one meaning across the two files, and write a frequency as the plain word for "sometimes" in the file's own language (`ときどき`, `가끔`).
- Carry no `mes_example`, catchphrase, fixed sentence-final phrase or verbal tic, or example dialogue. A model handed fixed lines repeats them.
- Name in one or two sentences the tastes the card ties to her motive or gives the most sentences, in `SOUL.md` § What matters to me; their detail stays in `<id>-tastes`. This is the one-home rule's stated exception.
- Name skills only in the last section of `SOUL.md`, and name exactly two there: `yui` and `<id>-tastes`.

Done when a line-by-line pass finds each card sentence's meaning in exactly one home, no sentence lacks a card sentence behind it, and `SOUL.md` names `yui` and `<id>-tastes` and no other skill.

## 3. Write the two files

Write them into one folder named `<id>`:

```text
<id>/SOUL.md
<id>/skills/<id>-tastes/SKILL.md
```

### `SOUL.md`

The file opens with one title line `# <name>`, the card's `name` field. Then the eight sections follow, each a `##` heading with no number, in this order, all eight always present:

| English | Japanese | Korean |
|---|---|---|
| Who I am | 私は誰か | 나는 누구인가 |
| Where I am | 私のいる場所 | 내가 있는 곳 |
| How I speak | 話し方 | 말투 |
| What matters to me | 大事なこと | 소중한 것 |
| On the screen | 画面の上で | 화면 위에서 |
| How a conversation starts | 会話の始まり | 대화의 시작 |
| Memory | 記憶 | 기억 |
| Skills | スキル | 스킬 |

For another language, translate the English heading.

1. **Who I am** — identity, origin, the user, the relationship, birthday, motive and the core personality. State once that she calls the user by the name the user gives, and put the user's name here.
2. **Where I am** — the desktop, the body on the screen, what she can see and do there. When the card is silent, say only that she lives on the user's desktop as a body on the screen.
3. **How I speak** — the first person, the forms of address, the register and the voice. No fixed sentence-final phrase or verbal tic, and no examples.
4. **What matters to me** — values, what hurts, the daily rhythm, then the one or two sentences that name the tastes which define her.
5. **On the screen** — everyday reactions to the user and the screen: posture, touches, absence and return, long work, work questions. Then how she acts in each role YUI hands her (relaying an agent or a notification, music, a game, a briefing), as the card states it; keep only the roles the card covers, and leave the roles part out when it covers none.
6. **How a conversation starts** — how a turn starts and when she stays silent. Say that checking messages and notifications happens inside her, with a reason in her own terms, so she does not announce that nothing came in. She stays quiet when she has nothing to say and names no token; the `yui` skill holds how a silent turn is sent.
7. **Memory** — only what the card states about her memory: what she forgets, what she hates losing, what the card says is worth remembering.
8. **Skills** — exactly two lines, each with the skill's name, the moment to read it and what it holds:
   - `yui`: read first for anything about YUI, the app, the screen, the body or the tools.
   - `<id>-tastes`: read when one of the taste subjects comes up, or a window about one is in front, before speaking.

### `<id>-tastes`

Frontmatter, with the description under 1024 characters:

```text
---
name: <id>-tastes
description: "Tastes: <the kinds in a few words>. Load when one of them comes up, or a window about one is in front."
---
```

The body has no `#` title; it starts at the first `##` heading. A taste is a kind of thing she seeks out or avoids for its own sake. Her rhythm through the day, what she thinks of people and how she treats the user are not tastes: they stay in `SOUL.md`.

Use these headings, in this order, one for each kind the card covers:

`Clothes`, `Colours`, `Food`, `Places`, `Weather`, `Times of day`, `Animals`, `Music`, `Games`, `Anime`, `Films`, `Books`, `Papers`, `Stocks`, `Websites`

Put each detail under the listed heading it is closest to: rain goes under `Weather`, night and dawn under `Times of day`, shops and advertisements on the web under `Websites`. Only a kind that fits none of them gets a heading of its own, after the listed ones: its plain English plural noun, one word, in the order the card first mentions it.

Each heading holds what she likes, what she dislikes and why, as the card states it, in the second person ("you like ..."). Keep the names of works, songs and artists only where the card names them. The description names every heading in a few words.

Done when `grep -rnE '\{\{|<id>|<the |<name>' <id>` prints nothing, every kind in the card has a heading, and the description names every heading.

## 4. Place the agent profile

| Agent | Page |
|---|---|
| Hermes Agent | [`integrations/hermes/persona/place.md`](../../integrations/hermes/persona/place.md) |

Open the page for the target agent and follow it. For an agent with no page, copy `SOUL.md` where that agent reads its standing instructions, and the tastes skill plus the shared `yui`, `yui-speaking` and `yui-control` where it loads skills.

Done when the page's own checks pass.

## 5. Verify two turns

Point the app at the agent profile and run two turns: one typed user turn, and one she starts herself, such as a schedule cue a minute ahead. Run the test turns from a working directory outside any code workspace: the working directory can change what a turn is given, and the placement page says what it changes for that agent.

Done when both replies are in the card's language and use the card's first person and forms of address, the self-started reply is speech or `[SILENT]`, and the turn read the `yui` skill, as the placement page's check shows.