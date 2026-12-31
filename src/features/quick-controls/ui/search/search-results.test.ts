// @vitest-environment jsdom
// What a search result can do: a match on another tab takes input, a group is found by its heading,
// and a press on any tab ends the search.

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createBasePaceSettings } from "../../../../settings/active-hours/base-pace-settings";
import { setLocale } from "../../../../ui/i18n";
import { createQuickControls } from "../quick-controls";
import { defaultQcArgs } from "../test-helpers";

beforeEach(() => setLocale("en"));

afterEach(() => {
  document.body.innerHTML = "";
  sessionStorage.clear();
});

function build() {
  const mount = document.body.appendChild(document.createElement("div"));
  const qc = createQuickControls({
    ...defaultQcArgs(mount),
    basePaceSettings: createBasePaceSettings(),
  });
  const input = qc.el.querySelector<HTMLInputElement>(".yui-search__input")!;
  const search = (q: string) =>
    act(() => {
      fireEvent.change(input, { target: { value: q } });
    });
  const panel = (id: string) => qc.el.querySelector<HTMLElement>(`#yui-panel-${id}`)!;
  return { qc, input, search, panel };
}

it("lets a match on another tab take input, and closes that tab again with the search", () => {
  const { qc, search, panel } = build();
  act(() => qc.open({ page: "talk" }));

  search("language");
  expect(panel("general").hidden).toBe(false);
  expect(panel("general").hasAttribute("inert")).toBe(false);

  search("");
  expect(panel("general").hasAttribute("inert")).toBe(true);
  expect(panel("talk").hasAttribute("inert")).toBe(false);
  qc.dispose();
});

it("finds a group by its heading and shows its rows with it", () => {
  const { qc, search, panel } = build();

  search("How often she speaks up");

  const pace = panel("talk").querySelector(".yui-base-pace-seg")!;
  expect(panel("talk").hidden).toBe(false);
  expect(pace.closest("[data-search-hidden]")).toBeNull();
  expect(qc.el.querySelector<HTMLElement>(".yui-search__empty")!.textContent).toBe("");
  qc.dispose();
});

it("ends the search on a press of the tab that is already selected", () => {
  const { qc, input, search } = build();
  act(() => qc.open({ page: "talk" }));
  search("language");

  act(() => qc.el.querySelector<HTMLButtonElement>("#yui-tab-talk")!.click());

  expect(input.value).toBe("");
  qc.dispose();
});

it("ends the search on an open without a page, leaving no match in a closed fold", () => {
  const { qc, input, search } = build();
  act(() => qc.open({ page: "talk" }));
  search("Address");
  const fold = qc.el.querySelector<HTMLDetailsElement>(
    "#yui-panel-connection details.yui-tabadvanced__fold",
  )!;
  expect(fold.open).toBe(true);
  expect(qc.el.querySelector("#yui-panel-connection .is-match")).not.toBeNull();

  act(() => qc.open());

  expect(input.value).toBe("");
  expect(fold.open).toBe(false);
  expect(qc.el.querySelector(".is-match")).toBeNull();
  expect(qc.el.querySelector("[data-search-hidden]")).toBeNull();
  qc.dispose();
});

it("opens on the Character tab when a card import left a notice there", () => {
  sessionStorage.setItem("yui.card-import-notice", "voice");
  const { qc, panel } = build();

  expect(panel("character").hidden).toBe(false);
  expect(panel("character").querySelector(".yui-card-notice")).not.toBeNull();
  qc.dispose();
});
