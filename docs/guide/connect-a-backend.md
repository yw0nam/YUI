---
description: "Connect OpenClaw, Hermes Agent or any OpenAI-compatible model to YUI, so your desktop character has something to think with."
---

# Connect a backend

Connect an agent that keeps its own memory, or any OpenAI-compatible model.

An agent that speaks the WebSocket contract, such as OpenClaw or Hermes Agent, connects over WebSocket: persistent memory, background work, Ask cards, backend commands and turns it starts on its own. A plain OpenAI-compatible endpoint is the simpler setup: chat, plus expressions and YUI's tools when the model calls tools, with the client sending the history.

![Settings window, Connection tab](/shots/settings-connection.webp)

## Setup

1. Right-click the character and choose **More**, then **Settings**.
2. Open the **Connection** tab. With no chat connected, it asks **Who do you want to connect with?**: **OpenClaw**, **Hermes Agent**, or **No agent yet**. Only the option you pick opens.
3. For OpenClaw or Hermes Agent, choose **Copy prompt** and give it to that agent. The agent sets up its side. Then you restart the agent's gateway, print its key with the command the tab shows, and paste the key into YUI.
4. For **No agent yet**, the tab links each agent's install guide. It also takes a server you already run: enter the **Server address** and a **Key** if it needs one, then choose **Connect**. That connection uses Chat Completions.
5. To set every field by hand, open **Advanced** and find the **Set up manually** group. Pick a **Provider**: OpenClaw, Hermes Agent, or Custom. OpenClaw and Hermes Agent set **Connection type** to WebSocket and fill their address (`http://127.0.0.1:18647` and `http://127.0.0.1:8646`). For Custom, enter the **Address** and the **Model** yourself, and set **Connection type** to Chat Completions.
6. Enter a **Key** if the provider needs one, close the window, and press `/` to type a message.

The line under a connection says whether that server answers. **Reconnect** checks again.

## Which protocol

**Connection type** sets the protocol. WebSocket is the agent path. Chat Completions is the shipped `configs/endpoints.json` default.

| Your backend | Protocol |
| --- | --- |
| An agent that speaks first (OpenClaw, Hermes Agent) | WebSocket |
| Any other server that answers requests, typed in by hand (Ollama, LM Studio, Groq, or your own) | Chat Completions |

## Tips

- The same OpenAI key goes into the **Key** field here and into the **TTS API key** under **Voice server** on **Voice**, so one key gives chat and voice.
- Chat Completions needs a model that calls tools, because YUI always declares its expression tool.
- **Thinking depth** sets how deeply the model thinks before it answers. A WebSocket backend decides this itself.

## Which model

We recommend a model with a long context length. A conversation grows with every turn, and so do the results of the tools she uses.

Her settings, your Threads, terminals and plugins go through one tool, `yui_run`, where the model writes a short script. The model has to support tool calling for that.

## What the connection remembers

With Chat Completions, the client sends the session transcript every turn. On WebSocket, the backend agent keeps it.

Conversation history is not long-term memory. For long-term memory, connect an agent that keeps its own memory, or add an external memory setup to the backend.

## Agents with an integration

[Hermes Agent](https://github.com/nousresearch/hermes-agent) is one optional backend. Its [integration README](https://github.com/yw0nam/YUI/blob/main/integrations/hermes/README.md) describes the wiring.

[OpenClaw](https://docs.openclaw.ai) is another. It connects through the OpenClaw channel plugin, and its [integration README](https://github.com/yw0nam/YUI/blob/main/integrations/openclaw/README.md) describes the wiring.

A WebSocket backend can ask you questions in an Ask card and offer slash commands ([Controls](controls.md)).

## Go deeper

- Exact keys in `configs/endpoints.json`: [Configuration](../reference/configuration.md).
- [Write a backend](write-a-backend.md): a walkthrough of the WebSocket contract for an agent author.
- [WebSocket transport](../reference/websocket-transport.md): the wire contract a WebSocket backend implements.
