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

The card's fields sit under `data` when the JSON carries `spec` and `spec_version`; a plain card holds them at the top level. Read `name`, `description`, `personality`, `scenario`, `system_prompt` and `post_history_instructions`. The language is the one the card's text is written in. `first_mes`, `alternate_greetings` and `mes_example` are not carried.

Write down:

- `id`: the lowercase slug of `name`, using letters, digits and hyphens.
- the name and the card's language.
- the user's name, when the user gives one. With no name, use the fallback word for the card's language: `User` for English, `ユーザー` for Japanese, `사용자` for Korean.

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
- Write nothing the card does not state, and give the character no job title such as secretary or assistant.
- Write each trait as what she does, and when. An adjective with no behaviour behind it takes its behaviour from the card, or is left out.
- State behaviour as what she does, not as what she holds back from.
- Keep one key word at one meaning across the two files, and write a frequency as a plain `sometimes`. A trait tied to a list of subjects fires on every one of them.
- Carry no `mes_example`, catchphrase, fixed sentence ending or example dialogue. A model handed fixed lines repeats them.
- Name the tastes that define her, in one or two sentences in `SOUL.md` § What matters to me, so they come up unprompted. Their detail stays in `<id>-tastes`.
- Name skills only in the last section of `SOUL.md`, and name exactly two there: `yui` and `<id>-tastes`.

Done when a line-by-line pass finds each card sentence's meaning in exactly one home, no sentence lacks a card sentence behind it, and `SOUL.md` names `yui` and `<id>-tastes` and no other skill.

## 3. Write the two files

Write them into one folder named `<id>`:

```text
<id>/SOUL.md
<id>/skills/<id>-tastes/SKILL.md
```

### `SOUL.md`

Each heading below is written in the card's language; the names here are the English meaning of each heading, not the literal text.

1. **Who I am** — identity, origin, the user, the relationship, birthday, motive and the core personality. State once that she calls the user by the name the user gives, and put the user's name here.
2. **Where I am** — the desktop, the body on the screen, what she can see and do there.
3. **How I speak** — the first person, the forms of address, the register and the voice. No sentence endings and no examples.
4. **What matters to me** — values, what hurts, the daily rhythm, then the one or two sentences that name the tastes which define her.
5. **On the screen** — everyday reactions to the user and the screen: posture, touches, absence and return, long work, work questions. Then how she acts in each role YUI hands her (relaying an agent or a notification, music, a game, a briefing), as the card states it; keep only the roles the card covers.
6. **How a conversation starts** — how a turn starts, the checks that happen backstage, when to stay silent. Say that checking messages and notifications happens inside her, with a reason in her own terms, so she does not announce that nothing came in.
7. **Memory** — only what the card states about her memory: what she forgets, what she hates losing, what the card says is worth remembering.
8. **Skills** — exactly two lines, each with the skill's name, the moment to read it and what it holds:
   - `yui`: read first for anything about YUI, the app, the screen, the body or the tools.
   - `<id>-tastes`: read when one of the taste subjects comes up, or a window about one is in front, before speaking.

### `<id>-tastes`

Frontmatter:

```text
---
name: <id>-tastes
description: "Tastes: <the subjects in a few words>. Load when one of them comes up, or a window about one is in front."
version: 1.0.0
metadata:
  tags: [<id>, persona, tastes]
---
```

Body: one `##` heading per subject the card covers, in English. Each heading holds what she likes, what she dislikes and why, as the card states it, in the second person ("you like ..."). Keep the names of works, songs and artists only where the card names them. The description names every subject in a few words, so the pointer in `SOUL.md` covers every branch.

Done when `grep -rn '__[A-Z]' <id>` prints nothing, every taste subject in the card has a heading, and the description names every subject.

## 4. Place the agent profile

| Agent | Page |
|---|---|
| Hermes Agent | [`integrations/hermes/persona/place.md`](../../integrations/hermes/persona/place.md) |

Open the page for the target agent and follow it. For an agent with no page, copy `SOUL.md` where that agent reads its standing instructions and the skills where it loads skills.

Done when the page's own checks pass.

## 5. Verify two turns

Point the app at the agent profile and run two turns: one typed user turn, and one turn she starts herself, such as a schedule cue a minute ahead. Run the test turns from a working directory outside any code workspace; from inside one, the backend adds its coding-agent block, which YUI turns never get.

Done when both replies are in the card's language and use the card's first person and forms of address, the self-started reply is speech or `[SILENT]`, and the turn's messages show `skill_view` reading `yui`.