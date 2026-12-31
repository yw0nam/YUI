/** step-aside-client.test.ts — the holds client's first read, subscribers and teardown, over fake shell seams. */

import { expect, it, vi } from "vitest";
import { createStepAsideClient, type StepAsideState } from "./step-aside-client";

type Handler = (event: { payload: StepAsideState }) => void;

function setup(read: Promise<StepAsideState>) {
  let handler: Handler | undefined;
  const unlisten = vi.fn();
  const listen = vi.fn(async (_event: string, cb: Handler) => {
    handler = cb;
    return unlisten;
  });
  const invoke = vi.fn((_command: string, _args?: Record<string, unknown>) => read);
  const client = createStepAsideClient({ invoke, listen });
  return {
    client,
    invoke,
    unlisten,
    handler: () => handler,
    fire: (state: StepAsideState) => handler?.({ payload: state }),
  };
}

/** Lets the client reach its fakes, which answer on a later microtask. */
async function flush(): Promise<void> {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

it("lets an event heard before the first read resolves win over the read", async () => {
  let resolveRead: (state: StepAsideState) => void = () => {};
  const read = new Promise<StepAsideState>((resolve) => {
    resolveRead = resolve;
  });
  const { client, handler, fire } = setup(read);
  await flush();
  expect(handler()).toBeTypeOf("function");

  fire({ manual: true, presentation: false });
  resolveRead({ manual: false, presentation: false });
  await client.ready;

  expect(client.get()).toEqual({ manual: true, presentation: false });
  client.dispose();
});

it("stops notifying a subscriber after its unsubscribe", async () => {
  const { client, handler, fire } = setup(Promise.resolve({ manual: false, presentation: false }));
  await flush();
  expect(handler()).toBeTypeOf("function");
  const heard = vi.fn();
  const off = client.subscribe(heard);

  fire({ manual: true, presentation: false });
  expect(heard).toHaveBeenCalledTimes(1);
  off();
  fire({ manual: false, presentation: false });

  expect(heard).toHaveBeenCalledTimes(1);
  client.dispose();
});

it("unlistens on dispose", async () => {
  const { client, unlisten } = setup(Promise.resolve({ manual: false, presentation: false }));
  await flush();

  expect(client.dispose).toBeTypeOf("function");
  client.dispose();

  expect(unlisten).toHaveBeenCalledOnce();
});

it("reports isAway while either manual or presentation hold is active", async () => {
  const { client, fire } = setup(Promise.resolve({ manual: false, presentation: false }));
  await flush();

  expect(client.isAway()).toBe(false);
  fire({ manual: true, presentation: false });
  expect(client.isAway()).toBe(true);
  fire({ manual: false, presentation: true });
  expect(client.isAway()).toBe(true);
  fire({ manual: false, presentation: false });
  expect(client.isAway()).toBe(false);
  client.dispose();
});
