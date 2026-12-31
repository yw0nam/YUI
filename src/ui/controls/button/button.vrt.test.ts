import { expect, it } from "vitest";
import "./button.css";

it("lets a caller's class outrank a variant, whichever stylesheet loads first", () => {
  const caller = document.createElement("style");
  caller.textContent = ".caller { color: rgb(1, 2, 3); }";
  document.head.prepend(caller);
  document.body.innerHTML = '<button class="yui-btn caller" data-variant="quiet">Run</button>';

  expect(getComputedStyle(document.querySelector("button")!).color).toBe("rgb(1, 2, 3)");
  caller.remove();
});

it.each(["soft", "link"])("hides a hidden %s button", (variant) => {
  document.body.innerHTML = `<button class="yui-btn" data-variant="${variant}" hidden>Run</button>`;

  expect(getComputedStyle(document.querySelector("button")!).display).toBe("none");
});
