---
description: "Character cards in YUI: write a persona, import and export cards, and share a character as one .yui file."
---

# Cards

A card holds her persona: her name, who she is, how she talks, and how a conversation opens.

![Settings window, Character tab with the card rows](/shots/settings-persona.webp)

## Import, edit, and export

1. **Import…** in the **Character file** row, under **Advanced** on **Character**, reads a [character file](#character-file) (`.yui`), a JSON card (`chara_card_v2`, `chara_card_v3`, or V1), or a PNG card from a SillyTavern-compatible tool. A Character.AI character needs a converter.
    - The new character takes the card's name, with a number added when that name is taken. It becomes active, with its own card and **Send personality to the agent** on.
    - A PNG card's image becomes the character's photo, framed on its top square. The photo button reframes it, and deleting the character deletes the file.
    - A file drop imports one file and shows the reason when it fails. During an import, a file drop is ignored.
2. Edit any field below.
    - An empty field sends nothing. **Name** renames the character too.
    - **Personality** holds Description, Personality and Scenario. **Advanced** holds **Greetings** and **Example dialogue and instructions**.
    - **Reset to default** returns the character to the default card.
    - With **Send personality to the agent** off, the backend gets only the expression instructions.
3. **Export…** in the **Character file** row lists what the [character file](#character-file) carries.
4. In that panel, **Export card only (PNG)…** writes the card into the character's photo and opens the save dialog for the PNG card, without a list or rights check. It is disabled without a photo.
    - Both exports write the card as `chara_card_v2`, named after the character. Fields that only V3 knows stay under `extensions`, and import keeps them.
    - Filler phrases are kept in `extensions.yui.filler`, so an exported card imports back with them.

<a id="preset-file"></a>

## Character file

A character file is one `.yui` file holding the card, the photo with its framing, the VRM, and the voice's reference clip. API keys, connection settings, chat history, and relation values never go in.

- **VRM.** A VRM that ships with the app goes in by id only, and a VRM set in the config file is left out. An imported VRM 1.0 is left out unless `allowRedistribution` is true.
- **VRM 0.x.** It is left out under `Redistribution_Prohibited` and goes in under any other license name. With no license, or `Other`, the list shows **Check needed** and the VRM still goes in.
- **Voice.** An imported voice's reference clip goes in. A voice with no local clip, such as the TTS server's own voice or a pasted voice id, is left out.
- **Rights check.** **Export…** stays disabled until the switch "I have the right to share these files" is on.
- **Import.** A character file creates a new character. Its VRM joins the VRM list and is selected for that character. A VRM that ships with the app is selected when this app has it.
- **Voice on import.** The clip is registered with your TTS server and selected when the provider takes reference clips (Irodori, Fish Audio). Otherwise the character keeps the default voice, and a line under the buttons says the voice could not be registered.
- **Voice names.** On Irodori, a name your list or the server already holds becomes `name 2`, then `name 3`, so no voice is replaced.

## Share a character

Share a character file (`.yui`) in the [Profiles](https://github.com/yw0nam/YUI/discussions/categories/profiles) category of GitHub Discussions.

Bundle only assets you have the right to redistribute in the `.yui` file. For a VRM or voice you cannot share, such as a BOOTH or VRoid Hub model, post a recipe that links to the original creator's page instead.

The [Community sharing hub](./contribute-a-plugin.md#community-sharing-hub) holds where to share each kind of work and the catalog review rules.

::: v-pre

## The fields

| Field | What the backend reads it as |
| --- | --- |
| Name | Her name, and what `{{char}}` becomes. |
| Description | Who she is: background, appearance, habits |
| Personality | Her traits, sent as `Personality: …` |
| Scenario | The situation she is in, sent as `Scenario: …` |
| Greeting | The line she opens a new conversation with |
| More greetings | Other greetings, one of them picked at random |
| Example dialogue | Sample exchanges, sent as `Example dialogue:`. In the **Example dialogue and instructions** row |
| System prompt | Replaces YUI's framing sentence; `{{original}}` puts it back. Shown as **Instructions** |
| Post-history instructions | A note sent after the history on every turn |

## Macros

- `{{char}}` becomes her name.
- `{{user}}` becomes **What they call me** under **General**, or the word for "User" in the UI language when empty.
- `{{original}}` works in System prompt and becomes YUI's framing sentence.

The client replaces these three and leaves any other `{{…}}` text as written.

## Active hours

The card's `extensions.yui.active_hours` carries the character's spans. An exported card imports back with them. **Talk first** edits the spans per character, under **Active hours**.

## Tips

- A character starts on the default card, Yui in the UI language, and follows a language change. Editing a field gives it its own card. That card stays as you wrote it. Only YUI's framing sentence and the `{{user}}` fallback follow the language.
- After **Start fresh**, she speaks one greeting at random and keeps it in the history.
- She does not greet at app start, on WebSocket, or with **Send personality to the agent** off. An imported character greets once from her card the first time her window opens.
- She also greets once when **Connection** finds an empty session, and when you replay **First conversation** under **General** → **Help**.
- On WebSocket the card section disables **Send personality to the agent**, the fields, and the greetings. The **Name** field stays editable.

:::

## Learn more

- [Character design](https://docs.sillytavern.app/usage/core-concepts/characterdesign/) in the SillyTavern docs
- [Tavern Card V2 specification](https://github.com/malfoyslastname/character-card-spec-v2)
