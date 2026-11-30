/** hand-entry.test.ts — the cases the Connection page's tests leave open: a toggle before the first entry, and a second opening. */

import { describe, expect, it, vi } from "vitest";
import { createHandEntry } from "./hand-entry";

function setup(open: boolean) {
  const state = { open };
  const enterChat = vi.fn();
  const entry = createHandEntry({ isOpen: () => state.open, isShown: () => true, enterChat });
  return { state, enterChat, entry };
}

describe("createHandEntry", () => {
  it("a toggle to open before the page's first entry reads nothing; the entry reads once", () => {
    const s = setup(true);

    s.entry.toggled();
    expect(s.enterChat).not.toHaveBeenCalled();

    s.entry.entered();
    s.entry.toggled();
    expect(s.enterChat).toHaveBeenCalledOnce();
  });

  it("closing then opening on the shown page reads again", () => {
    const s = setup(true);
    s.entry.entered();

    s.state.open = false;
    s.entry.toggled();
    s.state.open = true;
    s.entry.toggled();

    expect(s.enterChat).toHaveBeenCalledTimes(2);
  });
});
