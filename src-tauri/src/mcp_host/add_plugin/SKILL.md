---
name: add-plugin
description: Add a new capability to YUI: attach an MCP server or write a small one. Use when the user wants the character to do something no listed tool can.
argument-hint: what to add
---

# Add a capability

The user approves every add, update and remove on a card that shows the launch command, the files and the key names. Work through the steps in order.

1. Ask the user what the character should be able to do, and whether it is for YUI only or also for another channel, such as Telegram. Done when the user has answered both.

2. If it is for another channel, or it must run on this agent's own machine (its files, its GPU), or it is a remote MCP server reached by a URL: attach it in this agent's own runtime, as that runtime documents. Tell the user it is attached there, and stop. YUI does nothing for it. Done when the user has heard that.

3. Ask the user before installing anything. Choose [an existing server](attach-existing.md) when a published one does the job, or [a small server you write](write-a-server.md) when none does. Done when the user approves the package or the code, and names the keys it needs, or says there are none.

4. If the server needs a key, ask the user to have it ready before you add, because the card closes after 60 s. Done when the user says it is ready.

5. Add it with `yui.plugins.add` through `yui_run`; `help()` prints its arguments. Then act on the answer:
   - `running: <n> tools (<names>)`: go to step 6.
   - `starting: …`: call `yui.plugins.list()` again later until the tools appear, then go to step 6.
   - `failed: …`: follow [the failure](update-remove.md).
   - `denied` or `denied: no answer in 60 s`: tell the user nothing was added, and stop. Add again only when the user asks.
   - `error: a request is already waiting`: wait for the open card to close, then add again.
   - `changed while waiting` or `timed out`: call `yui.plugins.list()` to see what runs, then add again if it is still missing.
   - `error: id taken`: ask the user which name to use.
   - `invalid <field>: <why>`: fix that field, then add again.

   Done when step 6 can run.

6. Prove the capability: call `yui.plugins.list()` to see the tool names, then `yui.plugins.call` once with a real request from the user. Done when a tool result answers that request.

7. Tell the user what the character can do now, and that an update or a removal asks for approval again ([update or remove](update-remove.md)). Done when the user has heard what the character can do now.
