// @vitest-environment jsdom
/** drop-cue.test.ts — the passive drag-hover overlay over the character stage. */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "../../../../ui/i18n";
import { createDropCue } from "./drop-cue";

beforeEach(() => setLocale("en"));
afterEach(() => {
  document.body.innerHTML = "";
});

describe("createDropCue", () => {
  it("draws the folder icon before its label and shows while active", () => {
    const host = document.body.appendChild(document.createElement("div"));
    const cue = createDropCue(host);
    const el = host.querySelector<HTMLElement>(".yui-drop-cue")!;

    expect(el.firstElementChild?.getAttribute("data-icon")).toBe("folder");
    expect(el.textContent).toBe("Drop to attach · read access starts when sent");
    expect(el.classList.contains("is-active")).toBe(false);

    cue.show();
    expect(el.classList.contains("is-active")).toBe(true);

    cue.hide();
    expect(el.classList.contains("is-active")).toBe(false);
    cue.dispose();
  });
});
