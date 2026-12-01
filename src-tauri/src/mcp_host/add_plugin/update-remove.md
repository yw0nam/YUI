# Update, remove, or fix a failed add

**Update.** Call `yui.plugins.add` again with the same `name` and the whole plugin: every server and every file, since the update replaces the plugin and what you leave out is gone. The keys saved before are kept. Done when the add answers `running` or `starting`.

**Remove.** Call `yui.plugins.remove(name)`. Done when the call returns and you have told the user the result.

**A failed add.** `failed: <server> <phase>: <reason>` names the phase that stopped:

- `spawn`: the command did not start.
- `initialize`: the MCP handshake did not complete.
- `list`: the tool list did not come back.

Read the `log:` lines under the answer for the detail.

If the reason names a missing runtime, Node or uv, ask the user to install it, and add again once they confirm. Otherwise fix the command or the server code that the log names, then add again. Done when the add answers `running` or `starting`.
