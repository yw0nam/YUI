# Connect a backend

Connect any OpenAI-compatible model, or an agent that keeps its own memory.

![Settings window, Connection page, Chat section with a provider and a model filled in](/shots/settings-connection.png)

## Setup

1. Right-click the character and choose **Settings**.
2. Open **Connection**. With no chat connected, it asks which agent you run: **OpenClaw**, **Hermes Agent**, or **No agent yet**. Only the option you pick opens.
3. For OpenClaw or Hermes Agent, choose **Copy prompt** and give it to that agent. The agent sets up its side. Then you restart the agent's gateway, print its key with the command the page shows, and paste the key into YUI.
4. For **No agent yet**, the page strongly recommends installing an agent, with each one's install guide. **If you don't want an agent, start with a free Gemini key** opens the Google Gemini key steps. After first connecting with a free key, **She starts conversations on her own** lets you turn proactive speech on or off.
5. To set a server by hand, choose **Set it by hand**. Pick a **Provider** (OpenAI, Ollama, LM Studio, Groq, Google Gemini, OpenClaw, Hermes Agent, or Custom).

   A preset fills **Chat server URL**. Google Gemini also fills **Chat model**. OpenClaw and Hermes Agent set **Type** to Push and fill their socket address (`http://127.0.0.1:18647` and `http://127.0.0.1:8646`). Enter the **Chat model** yourself when the preset fills no model. Ollama and LM Studio must be running.

6. Enter a **Chat API key** if the provider needs one, close the window, and press `/` to type a message.

The line under a connection says whether that server answers. **Reconnect** checks again.

## Which protocol

**Type** sets the protocol. Chat Completions is the default.

| Your backend | Protocol |
| --- | --- |
| A server that only serves a model (Ollama, LM Studio, Groq, Google Gemini) | Chat Completions |
| A server that keeps the conversation | Responses |
| An agent that speaks first | Push |

## Tips

- The same OpenAI key goes into **Chat API key** and into the **TTS API key** on the Voice page, so one key gives chat and voice.
- Chat Completions needs a model that calls tools, because YUI always declares its expression tool (for example qwen3 on Ollama).
- A Responses server that keeps no responses answers 404 on every later turn, and the bubble shows a reset notice. Pick Chat Completions for it.
- Google Gemini has a free tier with a daily limit, and the key comes from [Google AI Studio](https://aistudio.google.com/apikey). On the free tier, Google may use what you send to improve its products, and people may review it.
- **Reasoning effort** sets how deeply the model thinks before it answers. A push backend decides this itself.

## What the connection remembers

With Chat Completions, the client sends the session transcript every turn. With Responses, the server keeps the history.

Conversation history is not long-term memory. For long-term memory, connect an agent that keeps its own memory, or add an external memory setup to the backend.

## Agents with an integration

[Hermes Agent](https://github.com/nousresearch/hermes-agent) is one optional backend. Its [integration README](https://github.com/yw0nam/YUI/blob/main/integrations/hermes/README.md) describes the wiring.

[OpenClaw](https://docs.openclaw.ai) is another. It connects through the OpenClaw channel plugin, and its [integration README](https://github.com/yw0nam/YUI/blob/main/integrations/openclaw/README.md) describes the wiring.

A push backend can ask you questions in an Ask card and offer slash commands ([Controls](controls.md)).

## Go deeper

- Exact keys in `configs/endpoints.json`: [Configuration](../reference/configuration.md).
- [Push transport](../reference/push-transport.md): the wire contract a push backend implements.
