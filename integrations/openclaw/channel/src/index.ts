// The OpenClaw channel plugin entry: registers the YUI channel.
import { defineChannelPluginEntry } from "openclaw/plugin-sdk/core";
import { yuiPlugin } from "./channel/plugin.js";

export default defineChannelPluginEntry({
  id: "yui",
  name: "YUI",
  description: "Serves YUI's push transport: a YUI desktop character talks to the agent over a local WebSocket.",
  plugin: yuiPlugin,
});
