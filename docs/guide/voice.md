---
description: "Give your desktop character a voice and ears: the text-to-speech and speech-to-text services YUI works with, and how to set each one up."
---

# Voice in and out

Speech out and speech in are two separate services. Both are optional.

![Settings window, Voice tab with the voice list](/shots/settings-voice.webp)

## Speak

1. On **Voice**, turn on **Speak replies aloud** under **{name}'s voice**.
2. Open **Advanced**, then the **Voice server** row under **Speech synthesis**. Pick a **Provider**: Irodori, OpenAI-compatible, Fish Audio, Qwen3-TTS, or Style-Bert-VITS2. Enter the **TTS API key** if the service needs one. The line under the row says whether the TTS server answers. **Reconnect** checks again.
3. Open the **Voice** row under **{name}'s voice** and pick a voice from its list. **Preview** plays a sample for a voice with a reference clip.

### Voice during a Focus

When a Focus starts, she asks in her speech bubble whether to turn her voice off for it. **Turn voice off** writes her replies as text until the Focus ends, and **Keep it on** leaves her voice on. She asks at each Focus, unless her voice cannot speak then. A reminder you asked for is still spoken.

While a Focus keeps her voice off, **Speak replies aloud** on **Voice** appears turned off with the note "Off until this Focus ends". Turning it on lets her speak again during that Focus. The status label shows a muted speaker with **Turn on** while the Focus runs.

### Voice server

The **Voice server** section works before a chat server is connected. Until a voice server is set, she answers in text.

- Until then, the **Voice** row offers Fish Audio setup: **Make a Fish Audio key** with **Open key page**, which opens Fish Audio's API key page in your browser, and **Paste the key**.
- **Turn on voice** tests the pasted key by reading your voice list. If Fish Audio accepts the key, YUI saves it with the Fish Audio provider, URL and model, and turns TTS on.
- The default voice for your app language joins the voice list and is selected. It is picked once, when voice is turned on. A later language change keeps it.
- Right after **Turn on voice**, a line says the voice is on. When her brain is not connected yet, that line adds that she will speak once it is, with a link to **Connection**.
- Once a voice server is set, the **Voice server** row shows its provider and **connected**. Its line under the fields shows the refused and unreachable states.
- The **Voice server** row holds the settings for any provider.

### Use an OpenAI-compatible TTS server

1. On **Voice**, open **Advanced**, then the **Voice server** row under **Speech synthesis**, and pick **OpenAI-compatible** as the **Provider**.
2. Set the speech synthesis server URL, for example `http://127.0.0.1:12393`, without `/v1`; the field starts empty. Set the **TTS model** your server expects (it starts at `tts-1`, the model openedai-speech serves). Clear or replace the **TTS API key**: YUI sends the saved key to the server at this URL.
3. Under the **Voice** row's list, paste a voice ID such as `ono_anna` into the **Paste a voice id** field and press **Enter** to save and select it. The list starts empty, and YUI keeps each URL's list and the character's pick for it.
4. A pasted ID's row has a delete button that removes it from the list, without sending a request. An ID that another provider's or server's list holds is refused with "Another provider or server already uses this voice ID".

### Add a Qwen3-TTS reference voice

1. Under **Voice server**, pick **Qwen3-TTS** as the **Provider**. Enter the root URL of your vLLM-Omni server and the served name of its Qwen3-TTS Base model.
2. Drop an audio clip on the **Voice** tab, or choose **Add from file…** in the **Voice** row. Enter the **Speaker name** and the **Consent recording ID**. Use the ID from the server operator’s own consent process. YUI forwards the ID to the server. For in-context cloning, enter the words spoken in the clip under **Reference transcript**.
3. Choose **Upload voice**. YUI selects the new voice. Select another row to change voices. To replace a reference, import again under the same name and supply its consent ID. The server's registration policy controls replacement.
4. To delete a voice from the server, choose **Delete** on its row, then **Delete?**.

### Use Style-Bert-VITS2

1. Start [Style-Bert-VITS2](https://github.com/litagin02/Style-Bert-VITS2)'s `server_fastapi.py` with a trained model. Under **Voice server**, pick **Style-Bert-VITS2** as the **Provider**. The default URL is `http://localhost:5000`.
2. Set **TTS model** to the model's folder name (default `jvnv-F1-jp`). Pick a speaker from that model's list. If the saved speaker is missing, YUI uses the first speaker in the list.
3. Her agent can pick one of the model's styles for a sentence. If it picks none, the server uses its default, `Neutral`. **Style weight** controls the style's strength. Raising **Length** slows speech. Both settings default to 1.

### Voice tuning

Once a voice server is set, **Advanced** holds a **{provider} tuning** group with one row for each setting of the active provider. Speed sets how fast she speaks, Variation how varied she sounds, Top P how predictable, and Steps how clean the voice is and how soon she starts.

Fish Audio has Speed, Variation and Top P. Irodori has Speed and Steps. OpenAI-compatible and Qwen3-TTS have Speed alone. Style-Bert-VITS2 has Style weight and Length.

A row shows the character's stored value or the provider's default. **Reset to default** appears beside the title once a value differs from its default, and returns every row of the active provider to its default. Each provider keeps its own values, and each character keeps its own. A change applies from her next sentence.

### When a line cannot be spoken

If part of her reply cannot be spoken (a deleted voice, an expired key, a quota limit, or a setting the server refuses), the speech bubble shows **Couldn't speak this reply · Open voice settings** under that reply once it ends.

It appears once per pet window run, and its action opens the **Voice** tab.

A thinking phrase or greeting that cannot be spoken shows no notice.

A reply that fails while the unified chat window is open shows none either, because that window hides her speech bubble. The notice is kept for the next failed reply.

When the voice server does not answer at all, the bubble shows **Voice server not connected · Reconnect** under that reply, once until the server answers again.

If no other status error is showing, the status label also shows an error icon with **Reconnect** until the server answers, a new turn starts, or 60 s pass.

In **Voice only** mode, any reply that fails to speak or plays no audio reveals its bubble automatically so the text is never lost.

**Reconnect** checks the server again without replaying the reply. The next reply also checks it by itself.

When the server answers with an error, the bubble shows **Couldn't speak this reply** instead.

## Listen

![Settings window, Voice tab with the listening rows](/shots/settings-listening.webp)

1. On **Voice**, open **Advanced**, then the **Speech recognition server** row under **Speech recognition**, and enter the **Speech recognition (STT) server URL**. Any OpenAI-compatible transcription server works. The line under the field says whether the STT server answers. **Reconnect** checks again.
2. In the main character's settings, under **When I speak**, turn on **Listen on the mic**, and enter the **STT API key** in the same **Speech recognition server** row if the server needs one.
3. Speak. When you stop, the audio goes to STT and arrives as your message.

The STT address, model, and language are one setting for every character.

### Push to talk

Hold a shortcut while you speak and let go to send, from any app. Use it with **Listen on the mic** off: with that switch on, YUI already sends what you say, and holding the shortcut only interrupts her. Push to talk is off until you set a shortcut, and it needs the STT server from step 1.

1. In the main character's settings, on **Voice**, under **When I speak**, click **Set shortcut** in the **Push to talk** row.
2. Press the keys: a letter, a number or Space with Control, Option or Command (Ctrl or Alt on Windows), or F1 to F20 alone. `Esc` keeps the old shortcut.
3. Hold the shortcut, speak, and let go.

- Holding it stops her when she is talking.
- A hold under 200 ms sends nothing. Holding for 60 seconds sends automatically.
- Shortcuts that other apps need, such as copy and paste, are refused. On Windows, so are the Windows key and F12.
- To turn it off, clear the shortcut with its cross.
- When the system refuses the shortcut, the row says so. Pick another one.

## Providers

| Provider | Kind | Needs |
| --- | --- | --- |
| Irodori | TTS | An Irodori TTS server that serves a v5 checkpoint on port 8088, and the model `irodori-tts` |
| OpenAI-compatible | TTS | Your server's URL and model, and the voice IDs it accepts |
| Fish Audio | TTS | A Fish Audio key, and the model `s2.1-pro-free` |
| Style-Bert-VITS2 | TTS | A running FastAPI server with a model and a speaker |
| Qwen3-TTS | TTS | vLLM-Omni serving a Qwen3-TTS Base checkpoint and an uploaded reference voice |
| OpenAI-compatible | STT | A server URL that includes `/v1`, plus a model such as `whisper-large-v3-turbo` on a hosted API |

## Tips

- Irodori serves Japanese only, so ask your backend to answer in Japanese.
- The OpenAI-compatible provider lists no voices of its own; paste the IDs your server accepts. Import is disabled for it; a pasted voice ID can be deleted.
- A voice from Fish Audio's public library works when you paste its voice id or page URL under the list.

## Go deeper

- [Configuration](../reference/configuration.md): every voice key, and what each provider sends.
- [Voice direction](tts-emotion/): the `voice` object each provider takes, and the Irodori tags, scopes and style caption.
