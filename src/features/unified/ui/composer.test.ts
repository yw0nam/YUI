// @vitest-environment jsdom
import { expect, it } from "vitest";
import { createComposer } from "./composer";

it("shares one combobox between the mention and Backend command lists and releases it on disposal", () => {
  const mount = document.createElement("div");
  document.body.append(mount);
  const composer = createComposer({ mount, cast: () => [], allowed: () => true });
  const field = mount.querySelector<HTMLTextAreaElement>("textarea")!;
  try {
    expect(field.getAttribute("aria-controls")).toBe("yui-uc-mention-list");
    expect(mount.querySelector<HTMLElement>(".yui-cmd-list")?.hidden).toBe(true);
    composer.dispose();
    expect(field.getAttribute("role")).toBeNull();
    expect(field.getAttribute("aria-controls")).toBeNull();
  } finally {
    composer.dispose();
    mount.remove();
  }
});

it("keeps a draft restored right after Escape in the always-open composer", async () => {
  const mount = document.createElement("div");
  document.body.append(mount);
  const composer = createComposer({ mount, cast: () => [], allowed: () => true });
  const field = mount.querySelector<HTMLTextAreaElement>("textarea")!;
  try {
    // The reveal's frame has landed, so Escape takes the fade path.
    await new Promise((resolve) => requestAnimationFrame(resolve));
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    composer.restore("draft");
    expect(field.value).toBe("draft");
  } finally {
    composer.dispose();
    mount.remove();
  }
});
