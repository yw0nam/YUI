import { expect, it } from "vitest";
import { page } from "vitest/browser";
import "../../../styles.css";
import type { MessageSurfaceOp } from "../../../io/bridge/message/surface-ops";
import { createUnifiedView } from "./unified-view";

const S = [
  "The weather was clear all morning, so I walked.",
  "The window let in a little of the spring air.",
  "I could not sleep last night and read an old book.",
  "Its hero kept a lighthouse in a small harbour town.",
  "On stormy nights he kept the lamp lit for the ships.",
  "I nearly cried at the end, but it left me warm.",
  "One day I would like to visit a town like that.",
  "Maybe we could go there together in the summer.",
];

const bubble = () => document.querySelector<HTMLElement>(".yui-uc .yui-bubble")!;
const text = () => document.querySelector(".yui-uc .yui-bubble__text")?.textContent ?? "";
const plate = () => document.querySelector(".yui-uc .yui-plate__name")?.textContent;
const typing = () => bubble().classList.contains("is-typing");

it("pages a voiced line in the unified box and hands the box on after its last page", async () => {
  await page.viewport(340, 600);
  document.body.innerHTML = '<div id="app"></div>';
  const view = createUnifiedView({
    mount: document.querySelector<HTMLElement>("#app")!,
    cast: () => [
      { id: "dawn", name: "Dawn" },
      { id: "hearth", name: "Hearth" },
    ],
    transcripts: () => [],
    mainId: () => "dawn",
    now: () => Date.now(),
    randomId: () => "send-1",
    focusWindow: async () => {},
    closeWindow: () => {},
    startDragging: () => {},
  });
  view.refresh();
  await document.fonts.ready;
  const dawn = (op: MessageSurfaceOp) => view.speechStream({ preset: "dawn", op });
  const hearth = (op: MessageSurfaceOp) => view.speechStream({ preset: "hearth", op });

  // Dawn's whole text arrives before her voice, and Hearth's reply arrives while she speaks.
  dawn({ op: "begin" });
  for (const [i, s] of S.entries()) {
    dawn({ op: "push", text: i < S.length - 1 ? `${s} ` : s, sentence: i });
  }
  dawn({ op: "end", defer: true });
  hearth({ op: "begin" });
  hearth({ op: "push", text: "Hearth here.", sentence: 0 });
  hearth({ op: "end" });
  dawn({ op: "playback", event: { sentence: 0, type: "start", durationMs: 1000 } });

  const pages: number[] = [];
  let first = 0;
  for (;;) {
    await expect.poll(() => text().startsWith(S[first]!), { timeout: 20_000 }).toBe(true);
    // A page being typed belongs to Dawn: Hearth waits.
    expect(plate()).toBe("Dawn");
    expect(text()).not.toContain("Hearth here.");
    await expect.poll(typing, { timeout: 20_000 }).toBe(false);
    const n = S.slice(first).filter((s) => text().includes(s)).length;
    pages.push(n);
    if (first + n === S.length) break;
    expect(bubble().classList.contains("is-paged")).toBe(true);
    expect(document.querySelector(".yui-uc .yui-bubble__more")?.classList.contains("is-on")).toBe(
      true,
    );
    // Every sentence on the page but the last ends: the page stays.
    for (let i = first; i < first + n; i++) {
      if (i > 0) dawn({ op: "playback", event: { sentence: i, type: "start", durationMs: 1000 } });
      if (i < first + n - 1) dawn({ op: "playback", event: { sentence: i, type: "end" } });
    }
    expect(text().startsWith(S[first]!)).toBe(true);
    // The page's last sentence ends: the next page shows.
    dawn({ op: "playback", event: { sentence: first + n - 1, type: "end" } });
    first += n;
  }
  expect(pages.length).toBeGreaterThan(1);

  // The last page is typed, its voice still plays: the box stays Dawn's.
  for (let i = first; i < S.length; i++) {
    if (i > 0) dawn({ op: "playback", event: { sentence: i, type: "start", durationMs: 1000 } });
    dawn({ op: "playback", event: { sentence: i, type: "end" } });
  }
  expect(plate()).toBe("Dawn");

  // Her voice finishes: Hearth's line takes the box.
  dawn({ op: "finish" });
  await expect.poll(() => text(), { timeout: 10_000 }).toBe("Hearth here.");
  expect(plate()).toBe("Hearth");

  view.dispose();
}, 90_000);
