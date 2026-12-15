// The OpenClaw channel plugin entry: registers the YUI channel and the client tools of its chats.
import { defineChannelPluginEntry } from "openclaw/plugin-sdk/core";
import { registerActivity } from "./activity/register.js";
import { yuiPlugin } from "./channel/plugin.js";
import { runningAccount } from "./gateway/running.js";
import { registerClientTools } from "./tools/register.js";

export default defineChannelPluginEntry({
  id: "yui",
  name: "YUI",
  description: "Serves YUI's WebSocket transport: a YUI desktop character talks to the agent over a local WebSocket.",
  plugin: yuiPlugin,
  registerFull(api) {
    registerClientTools(api, (accountId) => runningAccount(accountId)?.tools);
    registerActivity(api);
  },
});
