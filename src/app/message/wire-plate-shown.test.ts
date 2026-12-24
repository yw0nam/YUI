// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import type { WebSocketClientState } from "../../io/chat/websocket/websocket-client";
import { createPetWindows } from "../../settings/preset/pet-windows";
import { wirePlateShown } from "./wire-plate-shown";

afterEach(() => localStorage.clear());

/** The plate as the window's socket and open characters leave it. */
function window() {
  const plate = { conn: "", shown: true };
  let tell: (state: WebSocketClientState) => void = () => {};
  const petWindows = createPetWindows();
  wirePlateShown({
    plate: {
      setConnection: (conn) => void (plate.conn = conn),
      setShown: (shown) => void (plate.shown = shown),
    },
    socket: {
      getState: () => ({ kind: "disconnected" }),
      onState: (cb) => {
        tell = cb;
        return () => {};
      },
    },
    petWindows,
  });
  return {
    read: () => [plate.shown, plate.conn],
    socket: (state: WebSocketClientState) => tell(state),
    petWindows,
  };
}

it("shows a lost connection through each new attempt until one is up", () => {
  const her = window();
  const seen = [her.read()];
  for (const state of [
    { kind: "connecting" },
    { kind: "reconnecting", delay_ms: 1_000 },
    { kind: "connecting" },
    { kind: "failed", code: 4401 },
    { kind: "ready", chat_id: "c1", base_url: "http://127.0.0.1:8646" },
  ] satisfies WebSocketClientState[]) {
    her.socket(state);
    seen.push(her.read());
  }

  expect(seen).toEqual([
    [false, "up"],
    [false, "up"],
    [true, "reconnecting"],
    [true, "reconnecting"],
    [true, "failed"],
    [false, "up"],
  ]);
});

it("shows while a second character is open, and hides once it closes", () => {
  const her = window();

  her.petWindows.open("natsume");
  const two = her.read();
  her.petWindows.close("natsume");

  expect([two, her.read()]).toEqual([
    [true, "up"],
    [false, "up"],
  ]);
});
