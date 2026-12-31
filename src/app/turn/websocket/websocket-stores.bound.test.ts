import { expect, it, vi } from "vitest";
import { createSettingsBridge } from "../../../io/bridge/settings-bridge";
import { publishWebSocketStores } from "./websocket-stores";

it("publishes WebSocket state and accepts reset requests for pet companions", () => {
  const bridge = createSettingsBridge(
    { emit: () => {}, listen: () => () => {} },
    { windowKind: "pet" },
  );
  const onReset = vi.spyOn(bridge, "onWebSocketReset"),
    onAsk = vi.spyOn(bridge, "onWebSocketStateAsk");
  const subscribe = () => () => {};
  const stores = {
    webSocketClient: { getState: () => ({ kind: "disconnected" }), onState: subscribe },
    delegations: { get: () => [], subscribe },
    reasoning: { get: () => ({}), subscribe },
  } as unknown as Parameters<typeof publishWebSocketStores>[0];
  publishWebSocketStores(stores, bridge, () => {});
  expect(onReset).toHaveBeenCalledTimes(1);
  expect(onAsk).toHaveBeenCalledTimes(1);
  bridge.dispose();
});
