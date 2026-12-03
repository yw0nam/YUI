// @vitest-environment jsdom
import { act, fireEvent, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { type CastChips, type CastState, createCastChips } from "./cast-chips";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CAST = [
  { id: "perlica", name: "Perlica" },
  { id: "natsume", name: "Natsume" },
  { id: "yui", name: "Yui" },
];

const disposers: Array<() => void> = [];

afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
  document.body.innerHTML = "";
});

function setup(onPick: (id: string) => void = () => {}) {
  const mount = document.createElement("div");
  document.body.append(mount);
  const onClose = vi.fn();
  const startDragging = vi.fn();
  const focusField = vi.fn();
  let chips!: CastChips;
  act(() => {
    chips = createCastChips({ mount, onClose, startDragging, onPick, focusField });
  });
  disposers.push(() => act(() => chips.dispose()));
  const radios = () => within(mount).queryAllByRole("radio");
  const render = (...args: Parameters<CastChips["render"]>) => act(() => chips.render(...args));
  return { mount, chips, render, onClose, startDragging, focusField, radios };
}

it("shows each open character with the state of its line, then everyone", () => {
  const { render, mount } = setup();

  render(CAST, (id) => (id === "perlica" ? "talk" : id === "natsume" ? "think" : "idle"), "yui");

  expect(
    [...mount.querySelectorAll<HTMLElement>(".yui-uc__chip")].map((c) => [
      c.textContent,
      c.dataset.state,
    ]),
  ).toEqual([
    ["Perlica", "talk"],
    ["Natsume", "think"],
    ["Yui", "idle"],
    ["everyone", undefined],
  ]);
});

it("is a radio group whose checked chip holds the tab stop, and a click picks and moves to the field", () => {
  const picked: string[] = [];
  const { render, mount, radios, focusField } = setup((id) => picked.push(id));

  render(CAST, () => "idle", "natsume");
  fireEvent.click(radios()[3]!);

  within(mount).getByRole("radiogroup", { name: "Send to" });
  expect(radios().map((r) => [r.dataset.id, r.getAttribute("aria-checked"), r.tabIndex])).toEqual([
    ["perlica", "false", -1],
    ["natsume", "true", 0],
    ["yui", "false", -1],
    ["everyone", "false", -1],
  ]);
  expect(picked).toEqual(["everyone"]);
  expect(focusField).toHaveBeenCalledOnce();
});

it("picks on a click whose press came before a state repaint", () => {
  const picked: string[] = [];
  const { render, radios } = setup((id) => picked.push(id));
  render(CAST, () => "idle", "perlica");
  const chip = radios()[1]!;

  fireEvent.pointerDown(chip, { bubbles: true, button: 0 });
  render(CAST, (id) => (id === "natsume" ? "talk" : "idle"), "perlica");
  fireEvent.click(chip);

  expect(picked).toEqual(["natsume"]);
});

it("closes on its ×, and drags the window from its grip and the row's empty space only", () => {
  const { render, mount, onClose, startDragging, radios } = setup();
  render(CAST, () => "idle", "perlica");

  const close = within(mount).getByRole("button", { name: "Close unified chat" });
  fireEvent.pointerDown(close, { button: 0 });
  fireEvent.click(close);
  fireEvent.pointerDown(radios()[0]!, { button: 0 });
  expect(startDragging).not.toHaveBeenCalled();

  fireEvent.pointerDown(mount.querySelector(".yui-uc__cast")!, { button: 0 });
  fireEvent.pointerDown(mount.querySelector(".yui-uc__grip")!, { button: 0 });

  expect(onClose).toHaveBeenCalledOnce();
  expect(startDragging).toHaveBeenCalledTimes(2);
});

it.each([
  { key: "ArrowRight", from: "natsume", to: "yui" },
  { key: "ArrowDown", from: "everyone", to: "perlica" },
  { key: "ArrowLeft", from: "perlica", to: "everyone" },
  { key: "ArrowUp", from: "natsume", to: "perlica" },
  { key: "Home", from: "yui", to: "perlica" },
  { key: "End", from: "perlica", to: "everyone" },
])("$key from $from picks and focuses $to", ({ key, from, to }) => {
  const picked: string[] = [];
  const { render, chips, radios } = setup((id) => {
    picked.push(id);
    chips.render(CAST, () => "idle", id);
  });
  render(CAST, () => "idle", from);
  const chip = radios().find((r) => r.dataset.id === from)!;
  chip.focus();

  fireEvent.keyDown(chip, { key, bubbles: true });

  expect(picked).toEqual([to]);
  expect((document.activeElement as HTMLElement).dataset.id).toBe(to);
});

it("keeps a focused chip focused when the states repaint", () => {
  const { render, radios } = setup();
  render(CAST, () => "idle", "perlica");
  radios()[1]!.focus();

  const talk: (id: string) => CastState = (id) => (id === "natsume" ? "talk" : "idle");
  render(CAST, talk, "perlica");

  expect((document.activeElement as HTMLElement).dataset.id).toBe("natsume");
});

it("keeps a tab stop with nothing checked, and focus when the focused chip's preset leaves", () => {
  const { render, radios } = setup();
  render(CAST, () => "idle", undefined);
  expect(radios().map((r) => r.tabIndex)).toEqual([0, -1, -1, -1]);

  radios()[1]!.focus();
  render([CAST[0]!, CAST[2]!], () => "idle", "yui");

  expect((document.activeElement as HTMLElement).dataset.id).toBe("yui");
});

it("puts a preset's face first and keeps the same node across a fresh entry with the same look", () => {
  const { render, radios } = setup();
  const photo = {
    id: "perlica",
    name: "Perlica",
    thumbnail: "asset://perlica.png",
    crop: { x: 0.1, y: 0.2, size: 0.5 },
  };
  render([photo], () => "idle", "perlica");
  const avatar = radios()[0]!.firstElementChild;

  expect(avatar?.tagName).toBe("SPAN");
  expect(avatar?.className).toBe("yui-uc__avatar");

  render(
    [{ ...photo, crop: { ...photo.crop } }],
    (id) => (id === "perlica" ? "talk" : "idle"),
    "perlica",
  );

  expect(radios()[0]!.dataset.state).toBe("talk");
  expect(radios()[0]!.firstElementChild).toBe(avatar);

  render([{ id: "natsume", name: "Natsume" }], () => "idle", "natsume");

  expect(radios()[0]!.firstElementChild?.className).toBe("yui-uc__dot");
  expect(radios()[0]!.firstElementChild?.tagName).toBe("SPAN");
});

it("shows Unnamed character when default or an entry has no resolved name", () => {
  const { render, mount } = setup();

  render(
    [
      { id: "default", name: "default" },
      { id: "p1", name: "" },
    ],
    () => "idle",
    "default",
  );

  expect(
    [...mount.querySelectorAll<HTMLElement>(".yui-uc__chip .yui-uc__chip-name")].map(
      (n) => n.textContent,
    ),
  ).toEqual(["Unnamed character", "Unnamed character", "everyone"]);
});
