import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SignalEnvelope, SignalGroup } from "../../../contract";
import type { SignalRecord } from "../../../io/chat/conversation/signal-history-store";
import { createSignalChipsModel } from "./signal-chips-model";

const MIN = 60_000;

function group(event_id: string, over: Partial<SignalEnvelope> = {}): SignalGroup {
  return {
    envelope: {
      source: "github",
      event_type: "ci.failed",
      delivery: "batched",
      event_id,
      occurred_at: 1,
      ...over,
    },
    items: [{ run: event_id }],
  };
}

function fakeHistory() {
  let rows: SignalRecord[] = [];
  const subs = new Set<() => void>();
  return {
    records: () => rows,
    subscribe(cb: () => void) {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    set(next: SignalRecord[]) {
      rows = next;
      for (const cb of subs) cb();
    },
  };
}

const row = (event_id: string, said: string | null, occurred_at = 1): SignalRecord => ({
  turn_id: "t1",
  event_id,
  source: "github",
  event_type: "ci.failed",
  label: null,
  delivery: "batched",
  ts: 1,
  said,
  occurred_at,
});

describe("createSignalChipsModel", () => {
  beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => vi.useRealTimers());

  it("lists the newest group first", () => {
    const model = createSignalChipsModel({ history: fakeHistory() });
    model.add(group("a"));
    model.add(group("b"));

    expect(model.list().map((i) => i.group.envelope.event_id)).toEqual(["b", "a"]);
  });

  it("a repeated event id replaces the group in place and keeps the first received time", () => {
    const model = createSignalChipsModel({ history: fakeHistory() });
    model.add(group("a"));
    model.add(group("b"));
    vi.advanceTimersByTime(5 * MIN);
    model.add(group("a", { label: "again" }));

    const [first, second] = model.list();
    expect(first!.group.envelope.event_id).toBe("b");
    expect(second!.group.envelope.label).toBe("again");
    expect(second!.received_at).toBe(1_000_000);
  });

  it("a newer state of a held event id moves it to the front with a new received time and delivery", () => {
    const model = createSignalChipsModel({ history: fakeHistory() });
    model.add(group("a", { delivery: "urgent" }));
    model.add(group("b"));
    vi.advanceTimersByTime(5 * MIN);
    model.add(group("a", { delivery: "batched", occurred_at: 2 }));

    expect(model.list().map((i) => [i.group.envelope.event_id, i.delivery, i.received_at])).toEqual(
      [
        ["a", "batched", 1_300_000],
        ["b", "batched", 1_000_000],
      ],
    );
  });

  it("an update that calls a batched group urgent keeps its chip batched", () => {
    const model = createSignalChipsModel({ history: fakeHistory() });
    model.add(group("a"));
    model.update(group("a", { delivery: "urgent", label: "updated" }));

    expect(model.list().map((i) => [i.group.envelope.label, i.delivery])).toEqual([
      ["updated", "batched"],
    ]);
  });

  it("dismiss removes the chip and tells subscribers", () => {
    const model = createSignalChipsModel({ history: fakeHistory() });
    const seen = vi.fn();
    model.add(group("a"));
    model.subscribe(seen);

    model.dismiss("a");

    expect(model.list()).toEqual([]);
    expect(seen).toHaveBeenCalledOnce();
  });

  it("a batched chip leaves 30 minutes after it arrived while an urgent one stays", () => {
    const model = createSignalChipsModel({ history: fakeHistory() });
    model.add(group("slow"));
    model.add(group("hot", { delivery: "urgent" }));

    vi.advanceTimersByTime(29 * MIN);
    expect(model.list()).toHaveLength(2);

    vi.advanceTimersByTime(MIN);
    expect(model.list().map((i) => i.group.envelope.event_id)).toEqual(["hot"]);

    vi.advanceTimersByTime(24 * 60 * MIN);
    expect(model.list()).toHaveLength(1);
  });

  it("a chip leaves once the character spoke about its state, and stays while she was silent", () => {
    const history = fakeHistory();
    const model = createSignalChipsModel({ history });
    model.add(group("a", { delivery: "urgent" }));
    model.add(group("b"));
    const ids = () => model.list().map((i) => i.group.envelope.event_id);

    history.set([row("a", null)]);
    expect(ids()).toEqual(["b", "a"]);

    history.set([row("a", "The agent waits.")]);
    expect(ids()).toEqual(["b"]);
  });

  it("a spoken record of a pane's earlier state keeps the chip of its newer state, which leaves once that state is spoken about", () => {
    const history = fakeHistory();
    const model = createSignalChipsModel({ history });
    model.add(group("a", { delivery: "urgent" }));
    model.add(group("a", { occurred_at: 2 }));
    const earlier = row("a", "The agent waits.", 1);

    history.set([earlier]);
    expect(model.list().map((i) => i.group.envelope.occurred_at)).toEqual([2]);

    history.set([earlier, row("a", "It finished.", 2)]);
    expect(model.list()).toEqual([]);
  });

  it("a state she already spoke about shows no chip when it is sent again, while a silent state keeps its chip", () => {
    const history = fakeHistory();
    const model = createSignalChipsModel({ history });
    model.add(group("a"));
    model.add(group("b"));
    history.set([row("a", "Build broke."), row("b", null)]);

    model.add(group("a"));
    model.add(group("b"));

    expect(model.list().map((i) => i.group.envelope.event_id)).toEqual(["b"]);
  });

  it("an older state of a held event id is ignored, and the newer one stays", () => {
    const model = createSignalChipsModel({ history: fakeHistory() });
    model.add(group("a", { occurred_at: 2, label: "newer" }));

    model.add(group("a", { occurred_at: 1, label: "older" }));

    expect(model.list().map((i) => i.group.envelope.label)).toEqual(["newer"]);
  });

  it.each([
    ["an unheld event id leaves the chips", group("c"), ["b", "a"], undefined, [{ run: "a" }]],
    [
      "another plugin's group leaves the chips",
      { ...group("a"), plugin: "q" },
      ["b", "a"],
      undefined,
      [{ run: "a" }],
    ],
    ["no items removes the chip", { ...group("a"), items: [] }, ["b"], undefined, []],
    [
      "items replace the group in place keeping received_at",
      { ...group("a", { label: "updated" }), items: [{ run: "new" }] },
      ["b", "a"],
      "updated",
      [{ run: "new" }],
    ],
  ])("update: %s", (_name, next, ids, label, items) => {
    const model = createSignalChipsModel({ history: fakeHistory() });
    model.add(group("a"));
    model.add(group("b"));
    vi.advanceTimersByTime(5 * MIN);
    model.update(next);

    const list = model.list();
    expect(list.map((i) => i.group.envelope.event_id)).toEqual(ids);
    const a = list.find((i) => i.group.envelope.event_id === "a");
    if (ids.includes("a")) {
      expect(a!.group.envelope.label).toBe(label);
      expect(a!.group.items).toEqual(items);
      expect(a!.received_at).toBe(1_000_000);
    }
  });
});
