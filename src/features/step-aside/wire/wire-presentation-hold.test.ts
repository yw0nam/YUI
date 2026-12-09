/** wire-presentation-hold.test.ts — the OS presentation signal held only while the setting allows it. */

import { expect, it, vi } from "vitest";
import type { OsEventPayload } from "../../../io/window/tauri-listen";
import { createFlagSettings } from "../../../settings/persisted-store";
import { wirePresentationHold } from "./wire-presentation-hold";

type Handler = (event: { payload: OsEventPayload }) => void;

function setup(enabled: boolean) {
  let handler: Handler | undefined;
  const listen = vi.fn(async (_event: string, cb: Handler) => {
    handler = cb;
    return vi.fn();
  });
  const setPresentation = vi.fn(async (_on: boolean) => {});
  const setting = createFlagSettings(enabled, { storage: { load: () => null, save: () => {} } });
  wirePresentationHold({
    client: { setPresentation },
    setting,
    log: { debug() {}, info() {}, warn() {}, error() {} },
    listen,
  });
  return {
    setPresentation,
    setting,
    fire: (presenting: boolean) =>
      handler?.({
        payload: { event_name: "os_presentation_mode", ts: 0, data: { presenting } },
      }),
  };
}

/** Lets the wire reach the injected listen, which answers on a later microtask. */
async function registered(): Promise<void> {
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
}

it("holds her aside once while the OS reports a presentation and the setting is on", async () => {
  const { setPresentation, fire } = setup(true);
  await registered();

  fire(true);
  fire(true);

  expect(setPresentation.mock.calls).toEqual([[true]]);
});

it("keeps her on screen until the setting is on", async () => {
  const { setPresentation, setting, fire } = setup(false);
  await registered();

  fire(true);
  expect(setPresentation).not.toHaveBeenCalled();

  setting.setEnabled(true);
  expect(setPresentation.mock.calls).toEqual([[true]]);
});

it("releases the hold when the setting turns off during a presentation", async () => {
  const { setPresentation, setting, fire } = setup(true);
  await registered();

  fire(true);
  setting.setEnabled(false);

  expect(setPresentation.mock.calls).toEqual([[true], [false]]);
});

it("ignores a presentation end before any hold, then holds anew", async () => {
  const { setPresentation, fire } = setup(true);
  await registered();

  fire(false);
  expect(setPresentation).not.toHaveBeenCalled();

  fire(true);
  expect(setPresentation.mock.calls).toEqual([[true]]);
});

it("releases a hold when the presentation ends", async () => {
  const { setPresentation, fire } = setup(true);
  await registered();

  fire(true);
  fire(false);

  expect(setPresentation.mock.calls).toEqual([[true], [false]]);
});
