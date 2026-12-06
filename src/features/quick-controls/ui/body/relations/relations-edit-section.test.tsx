// @vitest-environment jsdom
// The Body page's Relations section: the rows, the slider's preview and commit, and the switch's effect.

import { cleanup, fireEvent, render } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RelationPreview } from "../../../../../contract/types";
import {
  createRelationsStore,
  type Relations,
} from "../../../../../settings/relations/relations-store";
import { createRelationsSwitch } from "../../../../../settings/relations/relations-switch";
import { setLocale } from "../../../../../ui/i18n";
import { pressSlider } from "../../test-helpers";
import { RelationsEditSection } from "./relations-edit-section";
import { createRelationsPort } from "./relations-port";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = new Date(2026, 9, 22, 12, 0).getTime();
const HOUR = 3_600_000;

const PRESETS = [
  { id: "default", name: "natsume" },
  { id: "aaaa0001", name: "shino" },
  { id: "bbbb0002", name: "carlotta" },
  { id: "cccc0003", name: "klukai" },
];

const OWN: Relations = {
  user: { value: 9, updated_at: NOW - HOUR, log: [{ at: NOW - HOUR, delta: 2, why: "said hi" }] },
  aaaa0001: { value: 14, updated_at: NOW - HOUR, log: [] },
  bbbb0002: { value: -6, updated_at: NOW - HOUR, log: [] },
};

describe("RelationsEditSection", () => {
  const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    setLocale("en");
  });

  afterEach(() => {
    act(() => cleanup());
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  function build(relations: Relations = OWN) {
    const store = createRelationsStore({ storage: { load: () => relations, save: () => {} } });
    const relationsSwitch = createRelationsSwitch({ load: () => null, save() {} });
    const preview = vi.fn<(crossing: RelationPreview) => void>();
    const view = (onPreview: (crossing: RelationPreview) => void) => (
      <RelationsEditSection
        {...createRelationsPort({
          store,
          relationsSwitch,
          self: "default",
          presets: () => PRESETS,
          preview: onPreview,
          isOpen: () => true,
          log,
        })}
      />
    );
    // Rendered into the document: Base UI registers a slider's thumb only while it is connected.
    const { container: el, rerender } = render(view(preview));
    const rows = () => [...el.querySelectorAll<HTMLElement>(".yui-relations__row")];
    const row = (target: string) =>
      el.querySelector<HTMLElement>(`.yui-relations__row[data-target="${target}"]`)!;
    return {
      el,
      store,
      relationsSwitch,
      rows,
      row,
      preview,
      changePreview: (next: (crossing: RelationPreview) => void) => rerender(view(next)),
    };
  }

  it("lists rated targets first, you first then close first, and unrated targets after", () => {
    const { rows, row } = build();
    const klukai = row("cccc0003");

    expect(rows().map((r) => r.dataset.target)).toEqual([
      "user",
      "aaaa0001",
      "bbbb0002",
      "cccc0003",
    ]);
    expect(klukai.classList.contains("is-unrated")).toBe(true);
    expect(klukai.querySelector(".yui-relations__value")?.textContent).toBe("0");
    expect(klukai.querySelector(".yui-row__sub")?.textContent).toBe("Not rated yet");
    expect(
      klukai.querySelector(".yui-relations__slider input")?.getAttribute("aria-valuetext"),
    ).toBe("Not rated yet");
  });

  it("previews a drag without writing, then commits on release with the manual reason, without the daily cap", () => {
    const { store, rows, row } = build();
    const slider = row("cccc0003").querySelector<HTMLInputElement>(".yui-relations__slider input")!;
    slider.focus();

    const drag = pressSlider(slider, 0.625);
    expect(row("cccc0003").querySelector(".yui-relations__value")?.textContent).toBe("+5");
    expect(slider.getAttribute("aria-valuetext")).toBe("warm, +5");
    expect(store.all().cccc0003).toBeUndefined();

    drag.release();

    expect(store.all().cccc0003).toEqual({
      value: 5,
      updated_at: NOW,
      log: [{ at: NOW, delta: 5, why: "set by the user" }],
    });
    expect(rows().map((r) => r.dataset.target)).toEqual([
      "user",
      "aaaa0001",
      "cccc0003",
      "bbbb0002",
    ]);
    expect(row("cccc0003").querySelector(".yui-row__sub")?.textContent).toBe(
      "warm · set by you · 0min",
    );
    expect(row("cccc0003").querySelector(".yui-relations__slider input")).toBe(slider);
    expect(document.activeElement).toBe(slider);
  });

  it("restores an unrated row released at 0 without writing or logging", () => {
    const { store, row } = build();
    const slider = row("cccc0003").querySelector<HTMLInputElement>(".yui-relations__slider input")!;

    const drag = pressSlider(slider, 0.625);
    drag.moveTo(0.5);
    drag.release();

    expect(store.all().cccc0003).toBeUndefined();
    expect(row("cccc0003").classList.contains("is-unrated")).toBe(true);
    expect(row("cccc0003").querySelector(".yui-row__sub")?.textContent).toBe("Not rated yet");
    expect(row("cccc0003").querySelector<HTMLElement>(".yui-hearts")?.dataset.attitude).toBe(
      "none",
    );
    expect(slider.getAttribute("aria-valuetext")).toBe("Not rated yet");
    expect(log.info).not.toHaveBeenCalledWith("relation_set", expect.anything());
  });

  it("sends each user slider crossing and closes with the committed attitude", () => {
    const { row, preview, store } = build({});
    const valuesAtPreview: (number | undefined)[] = [];
    preview.mockImplementation(() => valuesAtPreview.push(store.current().user?.value));
    const slider = row("user").querySelector<HTMLInputElement>(".yui-relations__slider input")!;
    slider.focus();

    const drag = pressSlider(slider, 0.625);
    drag.moveTo(0.825);

    expect(preview.mock.calls).toEqual([
      [{ from: "none", to: "warm" }],
      [{ from: "warm", to: "close" }],
    ]);

    drag.release();
    expect(preview.mock.calls).toEqual([
      [{ from: "none", to: "warm" }],
      [{ from: "warm", to: "close" }],
      [{ from: "close", to: "close" }],
    ]);
    expect(valuesAtPreview).toEqual([undefined, undefined, 13]);
  });

  it("sends a crossing and a committed preview for one keyboard step", () => {
    const { row, preview, store } = build({
      user: { value: 3, updated_at: NOW - HOUR, log: [] },
    });
    const slider = row("user").querySelector<HTMLInputElement>(".yui-relations__slider input")!;

    fireEvent.keyDown(slider, { key: "ArrowRight" });

    expect(store.current().user?.value).toBe(4);
    expect(preview.mock.calls).toEqual([
      [{ from: "neutral", to: "warm" }],
      [{ from: "warm", to: "warm" }],
    ]);
  });

  it("sends no preview on teardown during a drag", () => {
    const { row, preview } = build({});
    const slider = row("user").querySelector<HTMLInputElement>(".yui-relations__slider input")!;
    pressSlider(slider, 0.625);
    preview.mockClear();

    act(() => cleanup());

    expect(preview.mock.calls).toEqual([]);
  });

  it("keeps a held drag's preview when the preview port changes", () => {
    const { row, preview, changePreview } = build({});
    const slider = row("user").querySelector<HTMLInputElement>(".yui-relations__slider input")!;
    pressSlider(slider, 0.625);
    const next = vi.fn<(crossing: RelationPreview) => void>();

    act(() => changePreview(next));

    expect(preview.mock.calls).toEqual([[{ from: "none", to: "warm" }]]);
    expect(next).not.toHaveBeenCalled();
  });

  it("re-bases the previewed attitude from the stored record, so a later drag previews its crossing", () => {
    const { store, row, preview } = build();
    const slider = () =>
      row("user").querySelector<HTMLInputElement>(".yui-relations__slider input")!;

    pressSlider(slider(), 0.625).release();
    act(() => {
      store.set("user", 0, "backend", NOW);
    });
    preview.mockClear();

    pressSlider(slider(), 0.625);

    expect(preview.mock.calls).toEqual([[{ from: "neutral", to: "warm" }]]);
  });

  it("never previews from a row whose target is not the user", () => {
    const { row, preview } = build({});
    const slider = row("aaaa0001").querySelector<HTMLInputElement>(".yui-relations__slider input")!;

    pressSlider(slider, 0.625);
    act(() => cleanup());

    expect(preview).not.toHaveBeenCalled();
  });

  it("hides the rows while the switch is off and shows them again", () => {
    const { el, relationsSwitch } = build();
    const shown = () =>
      [".yui-relations__rows", ".yui-relations__note", ".yui-relations__off"].map(
        (s) => !el.querySelector<HTMLElement>(s)!.hidden,
      );

    act(() => relationsSwitch.setEnabled(false));
    expect(shown()).toEqual([false, false, true]);

    act(() => relationsSwitch.setEnabled(true));
    expect(shown()).toEqual([true, true, false]);
  });
});
