# Connect a backend

Connect an agent that keeps its own memory, or any OpenAI-compatible model.

An agent that speaks the push contract, such as OpenClaw or Hermes Agent, connects over Push: persistent memory, background work, Ask cards, backend commands and turns it starts on its own. A plain OpenAI-compatible endpoint is the light path: chat, plus expressions and YUI's tools when the model calls tools, with the client sending the history.

Deprecated: the OpenAI, Ollama, LM Studio, Groq and Google Gemini presets, and the free Gemini key, are removed in v0.9.0 ([#2499](https://github.com/yw0nam/YUI/issues/2499)). The OpenClaw and Hermes Agent presets stay, and so does a backend typed by hand on Chat Completions.

![Settings window, Connection page, Chat section with a provider and a model filled in](/shots/settings-connection.png)

## Setup

1. Right-click the character and choose **Settings**.
2. Open **Connection**. With no chat connected, it asks which agent you run: **OpenClaw**, **Hermes Agent**, or **No agent yet**. Only the option you pick opens.
3. For OpenClaw or Hermes Agent, choose **Copy prompt** and give it to that agent. The agent sets up its side. Then you restart the agent's gateway, print its key with the command the page shows, and paste the key into YUI.
4. For **No agent yet**, the page strongly recommends installing an agent, with each one's install guide. **If you don't want an agent, start with a free Gemini key** opens the Google Gemini key steps. After first connecting with a free key, **She starts conversations on her own** lets you turn proactive speech on or off.
5. To set a server by hand, choose **Set it by hand**. Pick a **Provider** (OpenAI, Ollama, LM Studio, Groq, Google Gemini, OpenClaw, Hermes Agent, or Custom). The first five are deprecated, removed in v0.9.0 ([#2499](https://github.com/yw0nam/YUI/issues/2499)).

   A preset fills **Chat server URL**. Google Gemini also fills **Chat model**. OpenClaw and Hermes Agent set **Type** to Push and fill their socket address (`http://127.0.0.1:18647` and `http://127.0.0.1:8646`). Enter the **Chat model** yourself when the preset fills no model. Ollama and LM Studio must be running.

6. Enter a **Chat API key** if the provider needs one, close the window, and press `/` to type a message.

The line under a connection says whether that server answers. **Reconnect** checks again.

## Which protocol

**Type** sets the protocol. Push is the agent path. Chat Completions is the shipped `configs/endpoints.json` default.

| Your backend | Protocol |
| --- | --- |
| An agent that speaks first (OpenClaw, Hermes Agent) | Push |
| A server that keeps the conversation | Responses (deprecated; removed in v0.9.0, [#2499](https://github.com/yw0nam/YUI/issues/2499)) |
| A server that only serves a model (Ollama, LM Studio, Groq, Google Gemini) | Chat Completions |

## Tips

- The same OpenAI key goes into **Chat API key** and into the **TTS API key** on the Voice page, so one key gives chat and voice.
- Chat Completions needs a model that calls tools, because YUI always declares its expression tool (for example qwen3 on Ollama).
- A Responses server (deprecated, removed in v0.9.0, [#2499](https://github.com/yw0nam/YUI/issues/2499)) that keeps no responses answers 404 on every later turn, and the bubble shows a reset notice. Pick Chat Completions for it.
- Deprecated: the free Gemini key is removed in v0.9.0 ([#2499](https://github.com/yw0nam/YUI/issues/2499)). Google Gemini has a free tier with a daily limit, and the key comes from [Google AI Studio](https://aistudio.google.com/apikey). On the free tier, Google may use what you send to improve its products, and people may review it.
- **Reasoning effort** sets how deeply the model thinks before it answers. A push backend decides this itself.

## What the connection remembers

With Chat Completions, the client sends the session transcript every turn. With Responses (deprecated, removed in v0.9.0, [#2499](https://github.com/yw0nam/YUI/issues/2499)), the server keeps it. On Push, the backend agent keeps it.

Conversation history is not long-term memory. For long-term memory, connect an agent that keeps its own memory, or add an external memory setup to the backend.

## Agents with an integration

[Hermes Agent](https://github.com/nousresearch/hermes-agent) is one optional backend. Its [integration README](https://github.com/yw0nam/YUI/blob/main/integrations/hermes/README.md) describes the wiring.

[OpenClaw](https://docs.openclaw.ai) is another. It connects through the OpenClaw channel plugin, and its [integration README](https://github.com/yw0nam/YUI/blob/main/integrations/openclaw/README.md) describes the wiring.

A push backend can ask you questions in an Ask card and offer slash commands ([Controls](controls.md)).

## Go deeper

- Exact keys in `configs/endpoints.json`: [Configuration](../reference/configuration.md).
- [Write a backend](write-a-backend.md): a walkthrough of the push contract for an agent author.
- [Push transport](../reference/push-transport.md): the wire contract a push backend implements.
