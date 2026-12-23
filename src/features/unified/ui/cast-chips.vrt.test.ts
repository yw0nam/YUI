// The unified chat's cast row, measured with the real stylesheets in WebKit.
import { expect, it } from "vitest";
import "../../../styles.css";
import "./unified-window.css";
import { createCastChips } from "./cast-chips";

it("a long name ends in an ellipsis and never sizes the row, and every chip is 28px tall", () => {
  document.body.innerHTML = '<div class="yui-uc"></div>';
  const chips = createCastChips({
    mount: document.querySelector<HTMLElement>(".yui-uc")!,
    onClose() {},
    startDragging() {},
    onPick() {},
    focusField() {},
  });
  chips.render(
    [
      { id: "a", name: "Seraphina Evergarden of the North" },
      { id: "b", name: "Yui" },
    ],
    () => "idle",
    "a",
  );
  const rects = [...document.querySelectorAll(".yui-uc__chip")].map((c) =>
    c.getBoundingClientRect(),
  );

  expect(rects.map((r) => r.height)).toEqual([28, 28, 28]);
  expect(rects[0]!.width).toBe(140);
  chips.dispose();
});
