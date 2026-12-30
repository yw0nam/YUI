import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { WebSocketClientState } from "../../../io/chat/websocket/websocket-client";
import { createTurnNotice } from "../../../ui/chips/turn-notice";
import { setLocale } from "../../../ui/i18n";
import { wireReleaseNotice } from "./wire-release-notice";

const ready = (backend_version?: string): WebSocketClientState => ({
  kind: "ready",
  chat_id: "yui-3f9a2c1d",
  base_url: "http://localhost:8646",
  ...(backend_version === undefined ? {} : { backend_version }),
});

function setup() {
  let state: WebSocketClientState = { kind: "connecting" };
  const subs = new Set<(next: WebSocketClientState) => void>();
  const notice = createTurnNotice();
  const openConnection = vi.fn();
  const unwire = wireReleaseNotice({
    socket: {
      getState: () => state,
      onState: (cb) => {
        subs.add(cb);
        return () => subs.delete(cb);
      },
    },
    appVersion: () => "0.8.2",
    presetName: (baseUrl) => (baseUrl === "http://localhost:8646" ? "Hermes Agent" : undefined),
    notice,
    openConnection,
  });
  const emit = (next: WebSocketClientState) => {
    state = next;
    for (const cb of subs) cb(next);
  };
  return { notice, openConnection, emit, unwire };
}

let current: ReturnType<typeof setup> | undefined;

beforeEach(() => setLocale("en"));
afterEach(() => {
  current?.unwire();
  current?.notice.dispose();
  current = undefined;
});

it("shows a notice naming the preset, with an Open Connection action, when ready names another release", () => {
  current = setup();
  current.emit(ready("0.8.1"));

  expect(current.notice.get()).toMatchObject({
    message: "Hermes Agent's YUI plugin is a different version",
    action: { label: "Open Connection" },
  });
  current.notice.get()?.action?.onClick();
  expect(current.openConnection).toHaveBeenCalledTimes(1);
});

it("names the backend by its role when no preset names the address", () => {
  current = setup();
  current.emit({
    ...ready("0.8.1"),
    base_url: "http://other.example:9000",
  } as WebSocketClientState);

  expect(current.notice.get()?.message).toBe(
    "The backend's YUI integration is a different version",
  );
});

it.each([["0.8.2"], [undefined]])("shows nothing when ready names %s", (named) => {
  current = setup();
  current.emit(ready(named));

  expect(current.notice.get()).toBeNull();
});

it("shows the notice once: a later differing ready after the notice cleared shows nothing", () => {
  current = setup();
  current.emit(ready("0.8.1"));
  expect(current.notice.get()?.message).toBe("Hermes Agent's YUI plugin is a different version");
  current.notice.clear();
  current.emit(ready("0.8.1"));

  expect(current.notice.get()).toBeNull();
});

it("takes the notice down when a later ready names the app's release", () => {
  current = setup();
  current.emit(ready("0.8.1"));
  current.emit({ kind: "reconnecting", delay_ms: 1000 });
  expect(current.notice.get()?.message).toBe("Hermes Agent's YUI plugin is a different version");
  current.emit(ready("0.8.2"));

  expect(current.notice.get()).toBeNull();
});
