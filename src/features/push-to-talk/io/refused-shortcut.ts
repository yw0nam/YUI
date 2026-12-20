/** The accelerator the OS refused, or null. */

import { channelMirror } from "../../../io/bridge/core/channel-table";
import type { StateMirror } from "../../../io/bridge/core/state-mirror";
import { channels, type SettingsBridge } from "../../../io/bridge/settings-bridge";

export interface RefusedShortcut {
  get(): string | null;
  set(value: string | null): void;
  subscribe(cb: (value: string | null) => void): () => void;
}

type PublishRefusedBridge = Pick<
  SettingsBridge,
  "emitPushToTalkRefused" | "onPushToTalkRefusedAsk"
>;
type MirrorRefusedBridge = Pick<SettingsBridge, "onPushToTalkRefused" | "emitPushToTalkRefusedAsk">;
type RefusedChannelBridge = Pick<
  SettingsBridge,
  | "emitPushToTalkRefused"
  | "onPushToTalkRefused"
  | "emitPushToTalkRefusedAsk"
  | "onPushToTalkRefusedAsk"
>;

export function createRefusedShortcut(): RefusedShortcut {
  let value: string | null = null;
  const subscribers = new Set<(value: string | null) => void>();
  return {
    get: () => value,
    set(next) {
      if (next === value) return;
      value = next;
      for (const cb of subscribers) cb(value);
    },
    subscribe(cb) {
      subscribers.add(cb);
      return () => {
        subscribers.delete(cb);
      };
    },
  };
}

/** Owner side: publishes every refusal and answers a mirror's ask. Returns its teardown. */
export function publishRefusedShortcut(deps: {
  store: Pick<RefusedShortcut, "get" | "subscribe">;
  bridge: PublishRefusedBridge;
}): () => void {
  return channelMirror(channels, "PushToTalkRefused", deps.bridge as RefusedChannelBridge).publish(
    deps.store,
  );
}

/** Reader side: mirrors the refusal the owning window last published. */
export function createMirroredRefusedShortcut(deps: {
  bridge: MirrorRefusedBridge;
}): StateMirror<string | null> {
  return channelMirror(channels, "PushToTalkRefused", deps.bridge as RefusedChannelBridge).create();
}
