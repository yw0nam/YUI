/** Fixed ports for tests that run a yui_run script without real settings. */

import type { StateSnapshot } from "../../../../contract";
import type { YuiRunPorts } from "./yui-run-tool";

const STATE: StateSnapshot = {
  time: "2026-12-19T12:00:00+09:00",
  timezone: "Asia/Seoul",
  body: {
    posture: { state: "standing" },
    since: 1_797_000_000_000,
    for_min: 0,
    place: "desktop",
    holding: null,
    mouth: null,
    away: null,
    position: { x: 0, y: 0, monitor: 0 },
    moving: false,
    vrm_id: null,
    vrm_label: null,
  },
  output: { voice: "on", bubble: "always" },
  mood: null,
  relations: [],
  together: null,
  last_together: null,
  characters: [{ name: "Yui", open: true, me: true }],
  running_since: "2026-11-26T09:00:00+09:00",
  permissions: { screen_recording: "granted" },
  decision_model: "off",
};

export function stubYuiRunPorts(): YuiRunPorts {
  return {
    settings: { read: () => ({ bubble: { keep: false } }), write: async () => ({}) },
    state: async () => STATE,
    info: async () => ({ os: "macos", bodies: [], voices: [], monitors: [] }),
    help: () => "help text",
    namespaces: {},
  };
}
