// @vitest-environment jsdom
/** artifact-chip.test.tsx — the Artifact reopen chip draws the doc icon and takes the pointer in her click-through window. */

import { act } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { setLocale } from "../../../../ui/i18n";
import { INTERACTIVE_OVERLAY_SELECTORS } from "../../../../ui/surfaces/interactive-overlay";
import { type ArtifactChip, createArtifactChip } from "./artifact-chip";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let chip: ArtifactChip | undefined;

afterEach(() => {
  act(() => chip?.dispose());
  chip = undefined;
  document.body.innerHTML = "";
});

it("draws the doc icon on the reopen chip", () => {
  setLocale("en");
  const mount = document.createElement("div");
  document.body.append(mount);
  chip = createArtifactChip({ mount, onReopen() {}, onDismiss() {} });
  act(() => {
    chip!.setState({ last: { id: "a1", title: "Plan" }, open: false });
  });
  const icon =
    mount.querySelector(".yui-artifact-chip__open [data-icon]")?.getAttribute("data-icon") ?? null;

  expect(icon).toBe("doc");
});

it("takes the pointer in her click-through window, except while the Character menu shows", () => {
  document.body.innerHTML = '<div class="yui-ui"></div>';
  const layer = document.querySelector<HTMLElement>(".yui-ui")!;
  chip = createArtifactChip({ mount: layer, onReopen() {}, onDismiss() {} });
  act(() => {
    chip!.setState({ last: { id: "a1", title: "Plan" }, open: false });
  });
  const hit = () =>
    INTERACTIVE_OVERLAY_SELECTORS.some((sel) =>
      layer.querySelector(".yui-artifact-chip")!.matches(sel),
    );

  expect(hit()).toBe(true);
  layer.setAttribute("data-menu-open", "");
  expect(hit()).toBe(false);
});
