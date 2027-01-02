/**
 * surface-doctrine.test.ts
 *
 * Guards two doctrine rules across the small-label-chip surfaces
 * (the status label) and the boot-error notice:
 *  - no surface takes a frosted backdrop-filter; each owns its contrast
 *    through Plate or a scrim instead of blur.
 *  - status colors come from tokens (--yui-accent / --yui-danger), never
 *    raw oklch literals baked into a single component.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (name: string): string => readFileSync(resolve(__dirname, name), "utf-8");

/** Slices a top-level CSS rule's body out by selector text (anchored to line start, no nesting). */
function extractBlock(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`^${escaped}\\s*\\{`, "m");
  const match = re.exec(css);
  if (!match) throw new Error(`selector not found: ${selector}`);
  const start = match.index + match[0].length;
  const end = css.indexOf("\n}", start);
  return css.slice(start, end);
}

describe("chip/pill and notice surfaces — no blur, scrim-strong background", () => {
  for (const file of ["../chips/status-label.css", "../notices/boot-error.css"]) {
    it(`${file} has no backdrop-filter (webkit-prefixed included)`, () => {
      expect(read(file)).not.toMatch(/backdrop-filter/);
    });

    it(`${file} styles the surface with scrim-strong, never bare scrim`, () => {
      const css = read(file);
      expect(css).toMatch(/var\(--yui-scrim-strong\)/);
      const withoutStrong = css.replace(/var\(--yui-scrim-strong\)/g, "");
      expect(withoutStrong).not.toMatch(/var\(--yui-scrim\)/);
    });
  }
});

describe("status-label.css — the status label's shape and colors come from tokens", () => {
  const css = (): string => read("../chips/status-label.css");

  it("sets the status label on the shared pill tokens, 1.75rem tall at the top edge", () => {
    const block = extractBlock(css(), ".yui-status");
    expect(block).toMatch(/top:\s*10px/);
    expect(block).toMatch(/height:\s*1\.75rem/);
    expect(block).toMatch(/border:\s*1px solid var\(--yui-edge\)/);
    expect(block).toMatch(/box-shadow:\s*var\(--yui-float\)/);
    expect(block).toMatch(/border-radius:\s*var\(--yui-radius-pill\)/);
    expect(block).toMatch(/font-size:\s*var\(--yui-fs-sub\)/);
    expect(block).toMatch(/font-weight:\s*500/);
  });

  it("carries no text-shadow", () => {
    expect(css()).not.toMatch(/text-shadow/);
  });

  it("colors each voice and tool dot and the failure edge from tokens, never the icons", () => {
    const c = css();
    expect(extractBlock(c, '.yui-status__dot[data-voice="fired"]')).toMatch(
      /box-shadow:\s*0 0 0 2px var\(--yui-accent-soft\)/,
    );
    expect(extractBlock(c, '.yui-status__dot[data-voice="error"]')).toMatch(/var\(--yui-danger\)/);
    expect(extractBlock(c, '.yui-status__dot[data-tool="running"]')).toMatch(
      /var\(--yui-text-dim\)/,
    );
    expect(extractBlock(c, '.yui-status__dot[data-tool="done"]')).toMatch(/var\(--yui-ok\)/);
    expect(extractBlock(c, ".yui-status__capture-dot")).toMatch(/var\(--yui-accent\)/);
    expect(extractBlock(c, ".yui-status.has-failure")).toMatch(/var\(--yui-danger-soft\)/);
    expect(extractBlock(c, ".yui-status.is-allow-all-only")).toMatch(/var\(--yui-accent-soft\)/);
    expect(extractBlock(c, ".yui-status__failure")).toMatch(/var\(--yui-danger-faint\)/);
    expect(c).not.toMatch(
      /\.yui-status__(?:voice\[data-voice="error"\]|allow-all-btn|failure)\s*\{[^}]*^\s*color:/m,
    );
  });

  it("stops every animation under reduced motion", () => {
    const reduced = css().slice(css().indexOf("@media (prefers-reduced-motion"));
    expect(reduced).toContain(".yui-status__dot");
    expect(reduced).toMatch(/animation:\s*none/);
  });

  it("keeps no padding on .yui-status__seg.is-open outside the hit-test selectors", () => {
    expect(extractBlock(css(), ".yui-status__seg.is-open")).not.toMatch(/padding/);
  });
});

// The One-Pulse Rule: the status label's dot is the only thing that animates in the character window.
describe("character-window chips — one pulse at a time", () => {
  it("only the status label's dot declares an animation in status-label.css", () => {
    const rules = read("../chips/status-label.css").match(
      /^[^{}@]+\{[^}]*animation:\s*yui-[^}]*\}/gm,
    );
    expect(rules?.length).toBeGreaterThan(0);
    for (const rule of rules ?? []) expect(rule).toMatch(/\.yui-status__dot/);
  });

  it("the delegation chip's dot holds still", () => {
    const css = read("../chips/delegation-chip.css");
    expect(css).not.toMatch(/@keyframes/);
    expect(extractBlock(css, ".yui-deleg__dot")).not.toMatch(/animation/);
  });
});

describe("surfaces.css — input error uses doctrine tokens", () => {
  it(".yui-input__error color is var(--yui-danger)", () => {
    const css = read("surfaces.css");
    const block = extractBlock(css, ".yui-input__error");
    expect(block).toMatch(/var\(--yui-danger\)/);
  });
});

// The divider above the start-fresh footer is the History tab's one separator;
// a border on the retention note would stack a second rule right beside it.
describe("history-section.css — a single separator above the start-fresh footer", () => {
  it(".yui-hist__foot owns its layout and muted typography with no border of its own", () => {
    const css = read("../../features/quick-controls/ui/history/history-section.css");
    const block = extractBlock(css, ".yui-hist__foot");
    expect(block).not.toMatch(/border-top/);
    expect(block).toMatch(/margin:\s*0/);
    expect(block).toMatch(/padding:\s*0\.625rem 0\.875rem/);
    expect(block).toMatch(/font-size:\s*var\(--yui-fs-sub\)/);
    expect(block).toMatch(/line-height:\s*1\.5/);
    expect(block).toMatch(/color:\s*var\(--yui-text-mute\)/);
    expect(block).toMatch(/text-wrap:\s*pretty/);
  });
});

/** Collects declarations from every top-level rule whose selector list includes `selector`. */
function extractAllDecls(css: string, selector: string): string {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const bodies: string[] = [];
  for (const m of stripped.matchAll(/(?:^|\n)([^{}@]+?)\s*\{([^}]*)\}/g)) {
    const parts = m[1].split(",").map((s) => s.trim());
    if (parts.includes(selector)) bodies.push(m[2]);
  }
  return bodies.join("\n");
}

// Monitor, VRM, and speaker list badges and speaker ellipsis live in asset-list.css as single owners.
describe("asset-list.css — single-owner badge and speaker truncation rules", () => {
  it("owns monitor/VRM badge alignment and speaker ellipsis declarations", () => {
    const css = read("../../features/quick-controls/ui/asset-list/asset-list.css");
    expect(extractAllDecls(css, ".yui-mon__badge")).toMatch(/margin-left:\s*auto/);
    expect(extractAllDecls(css, ".yui-vrm__badge")).toMatch(/margin-left:\s*auto/);
    expect(extractAllDecls(css, ".yui-spk__body")).toMatch(/overflow:\s*hidden/);
    const spkName = extractAllDecls(css, ".yui-spk__name");
    expect(spkName).toMatch(/overflow:\s*hidden/);
    expect(spkName).toMatch(/text-overflow:\s*ellipsis/);
    expect(spkName).toMatch(/white-space:\s*nowrap/);
    expect(extractAllDecls(css, ".yui-spk__badge")).toMatch(/flex:\s*0 0 auto/);
  });
});

// A class-level `display` outranks the UA [hidden] rule, so every such component
// has to restate [hidden] itself or the attribute silently stops hiding it.
describe("controls.css — components with a display rule honour [hidden]", () => {
  it(".yui-confirm sets display:none under [hidden]", () => {
    const css = read("../controls/controls.css");
    expect(extractBlock(css, ".yui-confirm")).toMatch(/display:/);
    expect(extractBlock(css, ".yui-confirm[hidden]")).toMatch(/display:\s*none/);
  });
});

// The panel's controls live in controls.css; quick-controls.css keeps the shell, the rail layout, the body and the sections.
describe("quick-controls.css — holds no control rules", () => {
  it("styles no switch, segment, slider or select", () => {
    const css = read("../../features/quick-controls/ui/quick-controls.css");
    for (const selector of [".yui-switch", ".yui-seg", ".yui-gain__slider", ".yui-select"]) {
      expect(css).not.toContain(selector);
    }
  });
});

// Same rule on the status line and the session lost line: each carries `display: flex`,
// so without its own [hidden] rule setting `hidden` on it leaves it painted in the layout.
describe("status line and session lost line — components with a display rule honour [hidden]", () => {
  it.each([
    ["../../features/quick-controls/ui/sections/status-line/chat-status.css", ".yui-chat-status"],
    [
      "../../features/quick-controls/ui/history/session/session-section.css",
      ".yui-session__deleg-lost",
    ],
  ])("%s hides %s under [hidden]", (path, selector) => {
    const css = read(path);
    expect(extractBlock(css, selector)).toMatch(/display:/);
    expect(extractBlock(css, `${selector}[hidden]`)).toMatch(/display:\s*none/);
  });
});

// Same rule on the overlay surfaces: the status label and its buttons carry `display: inline-flex`,
// so without their own [hidden] rule a hidden segment keeps painting.
describe("surfaces.css — components with a display rule honour [hidden]", () => {
  it(".yui-status and its children set display:none under [hidden]", () => {
    const css = read("../chips/status-label.css");
    expect(extractBlock(css, ".yui-status")).toMatch(/display:/);
    expect(extractBlock(css, ".yui-status[hidden],\n.yui-status [hidden]")).toMatch(
      /display:\s*none/,
    );
  });
});

// The message window reuses the bubble and the input verbatim, so the cloud outline stays
// where doctrine puts it — on the bubble — and the plate takes a strong scrim instead.
describe("message-window.css — the plate is a chip, not a frosted panel", () => {
  // surfaces.css is injected after this file, so a single-class root rule would lose the
  // specificity tie to `.yui-ui` and leave the column absolutely positioned.
  it("qualifies the column rule with both classes", () => {
    expect(read("../message/message-window.css")).toMatch(/^\.yui-ui\.yui-ui--message\s*\{/m);
  });

  it("adds no backdrop-filter of its own", () => {
    expect(read("../message/message-window.css")).not.toMatch(/backdrop-filter/);
    expect(read("../message/message-plate.css")).not.toMatch(/backdrop-filter/);
  });

  it("styles the plate with scrim-strong", () => {
    expect(extractBlock(read("../message/message-plate.css"), ".yui-plate")).toMatch(
      /var\(--yui-scrim-strong\)/,
    );
  });

  // In flow, a closed input whose display rule outranks [hidden] would hold the column
  // open at composer height, so the idle window would never shrink back to its handle.
  it("keeps a closed input out of the flow column", () => {
    expect(
      extractBlock(read("../message/message-window.css"), ".yui-ui--message .yui-input[hidden]"),
    ).toMatch(/display:\s*none/);
  });
});

// The chip's list opens at min-width: 15rem anchored to the chip's left edge in
// delegation-chip.css, which overruns the window's fixed 340px column; the message
// window instead wraps the list onto its own full-width line under the plate row.
describe("message-window.css — the delegation list wraps under the plate row", () => {
  it("lets the plate row wrap onto a second line", () => {
    expect(extractBlock(read("../message/message-window.css"), ".yui-plate-row")).toMatch(
      /flex-wrap:\s*wrap/,
    );
  });

  it("spans the list the full row width instead of anchoring beside the chip", () => {
    const block = extractBlock(
      read("../message/message-window.css"),
      ".yui-ui--message .yui-deleg__list",
    );
    expect(block).toMatch(/flex:\s*1 0 100%/);
    expect(block).toMatch(/min-width:\s*0/);
    expect(block).toMatch(/box-sizing:\s*border-box/);
  });

  it("keeps a hidden chip out of the flow row", () => {
    expect(
      extractBlock(read("../message/message-window.css"), ".yui-ui--message .yui-deleg[hidden]"),
    ).toMatch(/display:\s*none/);
  });
});

// The bubble is a positioning wrapper around a box: the cloud frame draws the plate and the
// outline behind the box's content, so the edge tools can sit outside it without being clipped.
describe("surfaces.css — the cloud frame carries the material", () => {
  const css = (): string => read("surfaces.css");

  it("leaves the wrapper bare: no background, no frost, no overflow", () => {
    const block = extractBlock(css(), ".yui-bubble");
    expect(block).not.toMatch(/background|backdrop-filter|overflow/);
  });

  it("leaves the box to its content, at the speech size with its scroller scrolling", () => {
    const block = extractBlock(css(), ".yui-bubble__box");
    expect(block).not.toMatch(/background|backdrop-filter/);
    expect(extractBlock(css(), ".yui-bubble__scroll")).toMatch(/overflow-y:\s*auto/);
    expect(block).toMatch(/font-size:\s*var\(--yui-fs-speech\)/);
  });

  it("fills the base cloud with Cloud plate through its fill variable and scopes Scrim to the character window's bubble", () => {
    const cloud = read("../cloud/cloud.css");
    expect(extractBlock(cloud, ".yui-cloud__shape")).toMatch(
      /fill:\s*var\(--yui-cloud-fill,\s*var\(--yui-cloud-plate\)\)/,
    );
    expect(cloud).toMatch(/stroke:\s*var\(--yui-cloud-line\)/);
    expect(css()).toMatch(
      /^\.yui-ui:not\(\.yui-ui--message\) > \.yui-bubble\s*\{[^}]*--yui-cloud-fill:\s*var\(--yui-scrim\)/m,
    );
  });

  it("fades the top of the scroller, not the wrapper, once it overflows", () => {
    expect(extractBlock(css(), ".yui-bubble.is-scrollable .yui-bubble__scroll")).toMatch(
      /mask-image/,
    );
  });

  // markdown.ts wraps the speech in a <span>; a block last paragraph would push the caret to its own line.
  it("runs the last speech paragraph inline so the streaming caret follows the text", () => {
    expect(extractBlock(css(), ".yui-bubble__text > span > p:last-child")).toMatch(
      /display:\s*inline/,
    );
  });

  it("clips the reasoning at six lines and scrolls it", () => {
    const block = extractBlock(css(), ".yui-bubble__think-text");
    expect(block).toMatch(/max-height:\s*calc\(6 \* 1\.45em\)/);
    expect(block).toMatch(/overflow-y:\s*auto/);
    expect(block).toMatch(/white-space:\s*pre-wrap/);
  });

  // The stream transport closes the reasoning cycle only after the speech, so both would blink.
  it("hides the reasoning cursor while the speech caret streams", () => {
    expect(
      extractBlock(css(), ".yui-bubble.is-streaming .yui-bubble__think-text.is-live::after"),
    ).toMatch(/content:\s*none/);
  });

  it("stops the live reasoning cursor under reduced motion", () => {
    const c = css();
    expect(extractBlock(c, ".yui-bubble__think-text.is-live::after")).toMatch(/animation:/);
    const reduced = c.slice(c.indexOf("@media (prefers-reduced-motion"));
    expect(reduced).toContain(".yui-bubble__think-text.is-live::after");
  });
});

// The whole bubble floats as one: plate, box, backlog and toggle ride one wrapper that only the bob transforms.
describe("surfaces.css — the bubble floats while it shows", () => {
  const css = (): string => read("surfaces.css");

  it("bobs only while the bubble is visible", () => {
    const c = css();
    expect(extractBlock(c, ".yui-bubble.is-visible .yui-bubble__float")).toMatch(
      /animation:\s*yui-bob\b/,
    );
    const rules = [...c.matchAll(/^([^\n{}@]*\.yui-bubble__float[^\n{}]*)\{/gm)].map((m) =>
      m[1].trim(),
    );
    expect(rules).toEqual([".yui-bubble.is-visible .yui-bubble__float"]);
  });

  it("holds still under reduced motion", () => {
    const c = css();
    const reduced = c.slice(c.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced.slice(0, reduced.indexOf("\n}"))).toMatch(
      /\.yui-bubble__float[^{]*\{\s*animation:\s*none/,
    );
  });
});

// The plate, the toggle and the ▼ ride the box's edges, so the box never shrinks or grows with its text.
describe("surfaces.css — the box keeps one width while it shows", () => {
  it("takes the bubble's full width cap in the character window, never its content's width", () => {
    const block = extractBlock(read("surfaces.css"), ".yui-bubble");
    expect(block).toMatch(/(?:^|\s)width:\s*min\(34ch, 78%\)/m);
    expect(block).not.toMatch(/max-content/);
  });

  it("takes the column's width in the message window", () => {
    expect(
      extractBlock(read("../message/message-window.css"), ".yui-ui--message .yui-bubble"),
    ).toMatch(/(?:^|\s)width:\s*100%/m);
  });
});

// The character window's bubble drops the 132px floor and caps at 24vh (20vh above input), never under three lines;
// the message and unified windows keep their in-flow box footprint.
describe("surfaces.css — compact character-window footprint, cap over three lines", () => {
  it("drops the 132px floor and tightens padding to 22/20/18 in the character window only", () => {
    const c = read("surfaces.css");
    const petBox = extractBlock(c, ".yui-ui:not(.yui-ui--message) .yui-bubble__box");
    expect(petBox).toMatch(/min-height:\s*0/);
    expect(petBox).toMatch(/--yui-bubble-pad-top:\s*22px/);
    expect(petBox).toMatch(/--yui-bubble-pad-bottom:\s*18px/);
    expect(petBox).toMatch(
      /padding:\s*var\(--yui-bubble-pad-top\) 20px var\(--yui-bubble-pad-bottom\)/,
    );
    // In-flow bubbles (.yui-ui--message) keep the 132px floor on the base box.
    expect(extractBlock(c, ".yui-bubble__box")).toMatch(/min-height:\s*min\(132px,/);
  });

  it("anchors at 8% and keeps three speech lines under the 24vh / 20vh cap", () => {
    const tokens = read("../tokens.css");
    expect(tokens).toMatch(/--yui-bubble-bottom:\s*8%;/);
    expect(tokens).toMatch(/--yui-dur-recede:\s*700ms;/);
    const c = read("surfaces.css");
    expect(extractBlock(c, ".yui-ui")).not.toMatch(/--yui-bubble-max-h/);
    const petRoot = extractBlock(c, ".yui-ui:not(.yui-ui--message)");
    expect(petRoot).toMatch(
      /--yui-bubble-three-lines:\s*calc\(3 \* 1\.75 \* var\(--yui-fs-speech\) \+ 40px\);/,
    );
    expect(petRoot).toMatch(/--yui-bubble-max-h:\s*max\(24vh, var\(--yui-bubble-three-lines\)\);/);
    expect(
      extractBlock(
        c,
        ".yui-ui:not(.yui-ui--message) .yui-bubble.is-above-input .yui-bubble__scroll",
      ),
    ).toMatch(
      /max-height:\s*calc\(\s*max\(min\(var\(--yui-bubble-max-h, 24vh\), 20vh\), var\(--yui-bubble-three-lines\)\)\s*-\s*var\(--yui-bubble-pad-top\)\s*-\s*var\(--yui-bubble-pad-bottom\)\s*\);/,
    );
  });

  // The actions sit under the scroller, so a cap on the box would let them squeeze the text to nothing.
  it("caps the scroller, net of the box's vertical padding, and leaves the box uncapped", () => {
    const c = read("surfaces.css");
    expect(extractBlock(c, ".yui-bubble__box")).not.toMatch(/max-height/);
    expect(extractBlock(c, ".yui-bubble__scroll")).toMatch(
      /max-height:\s*calc\(\s*var\(--yui-bubble-max-h, 34vh\)\s*-\s*var\(--yui-bubble-pad-top\)\s*-\s*var\(--yui-bubble-pad-bottom\)\s*\);/,
    );
    const message = read("../message/message-window.css");
    expect(
      extractBlock(message, ".yui-ui--message .yui-bubble.is-above-input .yui-bubble__scroll"),
    ).toMatch(
      /max-height:\s*calc\(\s*var\(--yui-bubble-max-h, 34vh\)\s*-\s*var\(--yui-bubble-pad-top\)\s*-\s*var\(--yui-bubble-pad-bottom\)\s*\);/,
    );
  });
});

// Entrance rises 4px from scale 0.94; recede dissolves over --yui-dur-recede ease; dismiss exits fast with a 4px sink;
// reduced motion drops slide/scale and keeps opacity-only transitions at the same durations.
describe("surfaces.css — bubble entrance, recede and dismiss motion", () => {
  it("defines entrance, recede, restore and dismiss transitions scoped for the character window", () => {
    const c = read("surfaces.css");
    expect(extractBlock(c, ".yui-ui:not(.yui-ui--message) > .yui-bubble")).toMatch(
      /transform:\s*translateX\(-50%\) translateY\(4px\) scale\(0\.94\)/,
    );
    expect(extractBlock(c, ".yui-ui:not(.yui-ui--message) > .yui-bubble.is-visible")).toMatch(
      /transform:\s*translateX\(-50%\) translateY\(0\) scale\(1\)/,
    );
    const receding = extractBlock(
      c,
      ".yui-ui:not(.yui-ui--message) > .yui-bubble.is-visible.is-receding",
    );
    expect(receding).toMatch(/opacity:\s*0/);
    expect(receding).toMatch(/transform:\s*translateX\(-50%\) translateY\(4px\) scale\(0\.98\)/);
    expect(receding).toMatch(/opacity var\(--yui-dur-recede\) ease/);
    expect(receding).toMatch(/transform var\(--yui-dur-recede\) ease/);
    const dismissing = extractBlock(c, ".yui-ui:not(.yui-ui--message) > .yui-bubble.is-dismissing");
    expect(dismissing).toMatch(/opacity:\s*0/);
    expect(dismissing).toMatch(/transform:\s*translateX\(-50%\) translateY\(4px\)/);
    expect(dismissing).toMatch(/opacity var\(--yui-dur-fast\) var\(--yui-ease\)/);
    expect(extractBlock(c, ".yui-ui:not(.yui-ui--message) > .yui-bubble.is-restored")).toMatch(
      /opacity var\(--yui-dur-fast\) var\(--yui-ease\)/,
    );
  });

  it("keeps opacity-only transitions at their own durations under reduced motion", () => {
    const c = read("surfaces.css");
    const reduced = c.slice(
      c.indexOf("@media (prefers-reduced-motion: reduce)"),
      c.indexOf("/* ════════════════════════════════════════════════════════════"),
    );
    expect(reduced).toMatch(
      /\.yui-ui:not\(\.yui-ui--message\) > \.yui-bubble\s*\{[^}]*transition-duration:\s*var\(--yui-dur\), 0s !important/,
    );
    expect(reduced).toMatch(
      /\.yui-ui:not\(\.yui-ui--message\) > \.yui-bubble\.is-visible\.is-receding\s*\{[^}]*transition-property:\s*opacity !important/,
    );
    expect(reduced).toMatch(
      /\.yui-ui:not\(\.yui-ui--message\) > \.yui-bubble\.is-visible\.is-receding\s*\{[^}]*transition-duration:\s*var\(--yui-dur-recede\) !important/,
    );
    expect(reduced).toMatch(
      /\.yui-ui:not\(\.yui-ui--message\) > \.yui-bubble\.is-visible\.is-receding\s*\{[^}]*transition-timing-function:\s*ease !important/,
    );
    expect(reduced).toMatch(
      /\.yui-ui:not\(\.yui-ui--message\) > \.yui-bubble\s*\{[^}]*transform:\s*translateX\(-50%\) !important/,
    );
  });

  it("hides the reply box, tools and plate in the receded pill-only state", () => {
    const c = read("surfaces.css");
    const receded = extractBlock(c, ".yui-ui:not(.yui-ui--message) > .yui-bubble.is-receded");
    expect(receded).toMatch(/opacity:\s*1/);
    expect(receded).toMatch(/pointer-events:\s*none/);
    expect(
      extractBlock(
        c,
        ".yui-ui:not(.yui-ui--message) > .yui-bubble.is-receded .yui-bubble__box,\n.yui-ui:not(.yui-ui--message) > .yui-bubble.is-receded .yui-bubble__tools,\n.yui-ui:not(.yui-ui--message) > .yui-bubble.is-receded .yui-bubble__frame > .yui-plate",
      ),
    ).toMatch(/display:\s*none/);
  });

  it("keeps Cloud plate fill, 132px/34vh footprint and 200ms fade for the message window while scoping Scrim and 24vh/recede to the character window", () => {
    const cloud = read("../cloud/cloud.css");
    const tokens = read("../tokens.css");
    const c = read("surfaces.css");
    const reduced = c.slice(
      c.indexOf("@media (prefers-reduced-motion: reduce)"),
      c.indexOf("/* ════════════════════════════════════════════════════════════"),
    );

    // Base cloud frame and tokens keep Cloud plate, 62px three-line floor, and 34vh cap for message/unified windows.
    expect(extractBlock(cloud, ".yui-cloud__shape")).toMatch(
      /fill:\s*var\(--yui-cloud-fill,\s*var\(--yui-cloud-plate\)\)/,
    );
    expect(tokens).toMatch(
      /--yui-bubble-three-lines:\s*calc\(3 \* 1\.75 \* var\(--yui-fs-speech\) \+ 62px\);/,
    );
    expect(tokens).toMatch(/--yui-bubble-max-h:\s*max\(34vh, var\(--yui-bubble-three-lines\)\);/);
    expect(extractBlock(c, ".yui-bubble__box")).toMatch(
      /min-height:\s*min\(132px, var\(--yui-bubble-max-h, 34vh\)\)/,
    );
    expect(extractBlock(c, ".yui-bubble__scroll")).toMatch(
      /max-height:\s*calc\(\s*var\(--yui-bubble-max-h, 34vh\)\s*-\s*var\(--yui-bubble-pad-top\)\s*-\s*var\(--yui-bubble-pad-bottom\)\s*\);/,
    );
    expect(extractBlock(c, ".yui-bubble")).toMatch(
      /transform:\s*translateX\(-50%\) scale\(0\.94\)/,
    );
    expect(reduced).toMatch(
      /\.yui-bubble\s*\{[^}]*transition-duration:\s*var\(--yui-dur-fast\), 0s !important/,
    );

    // Character-window overrides live solely under .yui-ui:not(.yui-ui--message).
    expect(c).toMatch(
      /^\.yui-ui:not\(\.yui-ui--message\) > \.yui-bubble\s*\{[^}]*--yui-cloud-fill:\s*var\(--yui-scrim\)/m,
    );
    expect(c).toMatch(
      /^\.yui-ui:not\(\.yui-ui--message\)\s*\{[^}]*--yui-bubble-three-lines:\s*calc\(3 \* 1\.75 \* var\(--yui-fs-speech\) \+ 40px\);[^}]*--yui-bubble-max-h:\s*max\(24vh, var\(--yui-bubble-three-lines\)\);/m,
    );
    expect(c).not.toMatch(/^\.yui-bubble\.is-visible\.is-receding\s*\{/m);
    expect(c).not.toMatch(/^\.yui-bubble\.is-dismissing\s*\{/m);
    expect(c).not.toMatch(/^\.yui-bubble\.is-restored\s*\{/m);
    expect(c).not.toMatch(/^\.yui-bubble\.is-receded\s*\{/m);
    expect(reduced).toMatch(
      /\.yui-ui:not\(\.yui-ui--message\) > \.yui-bubble\.is-visible\.is-receding\s*\{[^}]*transition-duration:\s*var\(--yui-dur-recede\) !important/,
    );
  });
});

// The toggle hangs under the box, so a bubble lifted above the input clears that overhang too.
describe("surfaces.css — the backlog toggle clears the input", () => {
  it("lifts the bubble by the toggle's overhang while the toggle shows above the open input", () => {
    expect(
      extractBlock(
        read("surfaces.css"),
        ".yui-ui:not(.yui-ui--message) .yui-bubble.is-above-input:has(.yui-bubble__backlog-toggle:not([hidden]))",
      ),
    ).toMatch(
      /--yui-bubble-rest-bottom:\s*calc\(var\(--yui-bubble-bottom\) \+ var\(--yui-backlog-overhang\)\);/,
    );
    expect(extractBlock(read("surfaces.css"), ".yui-bubble")).toMatch(
      /bottom:\s*var\(--yui-bubble-rest-bottom\);/,
    );
  });
});

// In the message window the plate sits in its own row, so it floats with the box and stays clear of an open backlog.
describe("message-window.css — the plate rides the floating box", () => {
  const css = (): string => read("../message/message-window.css");

  it("floats the plate only while the bubble shows", () => {
    expect(
      extractBlock(
        css(),
        ".yui-ui--message .yui-plate-row:has(+ .yui-bubble.is-visible) > .yui-plate",
      ),
    ).toMatch(/animation:\s*yui-bob\b/);
  });

  it("holds the plate still under reduced motion", () => {
    const c = css();
    const reduced = c.slice(c.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(
      /\.yui-plate-row:has\(\+ \.yui-bubble\.is-visible\) > \.yui-plate\s*\{\s*animation:\s*none/,
    );
  });

  it("tucks the box under the plate only while the backlog is closed", () => {
    expect(css()).toMatch(
      /\+ \.yui-bubble:not\(:has\(\.yui-bubble__backlog:not\(\[hidden\]\)\)\)\s*\{\s*margin-top:\s*-23px/,
    );
  });
});

// The scrim alpha carries contrast on the bubble, composer and plate; none adds a text shadow.
describe("bubble, composer and plate — no text shadow", () => {
  for (const file of [
    "surfaces.css",
    "../message/message-window.css",
    "../message/message-plate.css",
  ]) {
    it(`${file} carries no text shadow`, () => {
      expect(read(file)).not.toMatch(/text-shadow/);
    });
  }
});

// Composer shares the speech bubble's cloud-family material and border, stepping to full accent on focus.
describe("composer — cloud-family styling", () => {
  it("styles .yui-input as a 20px cloud-plate composer with a 1.5px cloud-line border that turns accent on focus, with no ring outside it", () => {
    const css = read("surfaces.css");
    const block = extractBlock(css, ".yui-input");
    expect(block).toMatch(/border-radius:\s*var\(--yui-radius-group\)/);
    expect(block).toMatch(/background:\s*var\(--yui-cloud-plate\)/);
    expect(block).toMatch(/border:\s*1\.5px solid var\(--yui-cloud-line\)/);

    const focused = extractBlock(css, ".yui-input:focus-within,\n.yui-input.is-dragover");
    expect(focused).toMatch(/border-color:\s*var\(--yui-accent\)/);
    expect(focused).not.toMatch(/box-shadow/);
  });

  it("uses accent-ink caret and accent-faint selection on .yui-input__field", () => {
    const css = read("surfaces.css");
    const field = extractBlock(css, ".yui-input__field");
    expect(field).toMatch(/caret-color:\s*var\(--yui-accent-ink\)/);
    expect(css).toMatch(/^\.yui-input__field::selection\s*\{/m);
    const selection = extractBlock(css, ".yui-input__field::selection");
    expect(selection).toMatch(/background:\s*var\(--yui-accent-faint\)/);
  });

  it("anchors @keyframes yui-input-ember at var(--yui-cloud-line)", () => {
    const css = read("../message/message-window.css");
    const start = css.indexOf("@keyframes yui-input-ember");
    expect(start).toBeGreaterThan(-1);
    const keyframe = css.slice(start, css.indexOf("\n}", start));
    expect(keyframe).toMatch(/0%,\s*100%\s*\{[^}]*border-color:\s*var\(--yui-cloud-line\)/);
  });
});
