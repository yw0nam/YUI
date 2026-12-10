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
    expect(block).toMatch(/top:\s*4\.5%/);
    expect(block).toMatch(/height:\s*1\.75rem/);
    expect(block).toMatch(/border:\s*1px solid var\(--yui-edge\)/);
    expect(block).toMatch(/box-shadow:\s*var\(--yui-float\)/);
    expect(block).toMatch(/border-radius:\s*var\(--yui-radius-pill\)/);
    expect(block).toMatch(/font-size:\s*var\(--yui-fs-sub\)/);
    expect(block).toMatch(/font-weight:\s*500/);
  });

  it("carries no text-shadow and no raw oklch literal", () => {
    expect(css()).not.toMatch(/text-shadow/);
    expect(css()).not.toMatch(/oklch\(/);
  });

  it("colors each voice state and the tool states from tokens", () => {
    const c = css();
    expect(extractBlock(c, '.yui-status__dot[data-voice="fired"]')).toMatch(
      /box-shadow:\s*0 0 0 2px var\(--yui-accent-soft\)/,
    );
    expect(extractBlock(c, '.yui-status__dot[data-voice="error"]')).toMatch(/var\(--yui-danger\)/);
    expect(extractBlock(c, '.yui-status__voice[data-voice="error"]')).toMatch(
      /color:\s*var\(--yui-danger\)/,
    );
    expect(extractBlock(c, '.yui-status__dot[data-tool="running"]')).toMatch(
      /var\(--yui-text-dim\)/,
    );
    expect(extractBlock(c, '.yui-status__dot[data-tool="done"]')).toMatch(/var\(--yui-ok\)/);
    expect(extractBlock(c, ".yui-status__capture-dot")).toMatch(/var\(--yui-accent\)/);
    expect(extractBlock(c, ".yui-status.has-failure")).toMatch(/var\(--yui-danger-soft\)/);
    expect(extractBlock(c, ".yui-status.is-allow-all-only")).toMatch(/var\(--yui-accent-soft\)/);
    expect(extractBlock(c, ".yui-status__allow-all-btn")).toMatch(
      /color:\s*var\(--yui-accent-ink\)/,
    );
    expect(extractBlock(c, ".yui-status__failure")).toMatch(/color:\s*var\(--yui-danger\)/);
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

// The status label's action reuses the inline-link idiom .yui-input__error-action already ships, so
// "this is clickable" reads identically on both error surfaces.
describe("status-label.css — the notice action", () => {
  it("underlines the action in accent-soft at rest", () => {
    const block = extractBlock(read("../chips/status-label.css"), ".yui-status__action");
    expect(block).toMatch(/text-decoration-color:\s*var\(--yui-accent-soft\)/);
  });

  it("ignites the action on hover and on keyboard focus alike", () => {
    const css = read("../chips/status-label.css");
    expect(css).toContain(".yui-status__action:hover,\n.yui-status__action:focus-visible");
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
  it(".yui-hist__foot carries no border of its own", () => {
    const css = read("../../features/quick-controls/ui/history/history-section.css");
    expect(extractBlock(css, ".yui-hist__foot")).not.toMatch(/border-top/);
  });
});

// A class-level `display` outranks the UA [hidden] rule, so every such component
// has to restate [hidden] itself or the attribute silently stops hiding it.
describe("controls.css — components with a display rule honour [hidden]", () => {
  for (const selector of [".yui-link-btn", ".yui-confirm"]) {
    it(`${selector} sets display:none under [hidden]`, () => {
      const css = read("../controls/controls.css");
      expect(extractBlock(css, selector)).toMatch(/display:/);
      expect(extractBlock(css, `${selector}[hidden]`)).toMatch(/display:\s*none/);
    });
  }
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

  it(".yui-input__pop sets display:none under [hidden]", () => {
    const css = read("surfaces.css");
    expect(extractBlock(css, ".yui-input__btn")).toMatch(/display:/);
    expect(extractBlock(css, ".yui-input__pop[hidden]")).toMatch(/display:\s*none/);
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

  it("takes its live-state color from the accent token, never a literal", () => {
    const css = read("../message/message-plate.css");
    expect(extractBlock(css, '.yui-plate[data-state="responding"] .yui-plate__dot')).toMatch(
      /var\(--yui-accent\)/,
    );
    expect(css).not.toMatch(/oklch\(/);
    expect(read("../message/message-window.css")).not.toMatch(/oklch\(/);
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

  it("fills and lines the cloud from the cloud tokens", () => {
    const cloud = read("../cloud/cloud.css");
    expect(cloud).toMatch(/fill:\s*var\(--yui-cloud-plate\)/);
    expect(cloud).toMatch(/stroke:\s*var\(--yui-cloud-line\)/);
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

// The longest common reply must fit the cap in force, so the box's floor never rises above it.
describe("surfaces.css — the box's floor stays under its cap, and its cap over three lines", () => {
  it("bounds the min-height by the cap, with the input closed and open", () => {
    const c = read("surfaces.css");
    expect(extractBlock(c, ".yui-bubble__box")).toMatch(
      /min-height:\s*min\(132px,\s*var\(--yui-bubble-max-h, 34vh\)\)/,
    );
    expect(extractBlock(c, ".yui-bubble.is-above-input .yui-bubble__box")).toMatch(
      /min-height:\s*min\(132px,[^;]*28vh\)/,
    );
  });

  it("keeps three speech lines under the cap, with the input closed and open", () => {
    expect(read("../tokens.css")).toMatch(
      /--yui-bubble-three-lines:\s*calc\(3 \* 1\.75 \* var\(--yui-fs-speech\) \+ 62px\);/,
    );
    expect(read("../tokens.css")).toMatch(
      /--yui-bubble-max-h:\s*max\(34vh, var\(--yui-bubble-three-lines\)\);/,
    );
    expect(
      extractBlock(read("surfaces.css"), ".yui-bubble.is-above-input .yui-bubble__scroll"),
    ).toMatch(
      /max-height:\s*calc\(\s*max\(min\(var\(--yui-bubble-max-h, 34vh\), 28vh\), var\(--yui-bubble-three-lines\)\)\s*-\s*var\(--yui-bubble-pad-top\)\s*-\s*var\(--yui-bubble-pad-bottom\)\s*\);/,
    );
  });

  // The actions sit under the scroller, so a cap on the box would let them squeeze the text to nothing.
  it("caps the scroller, net of the box's vertical padding, and leaves the box uncapped", () => {
    const c = read("surfaces.css");
    expect(extractBlock(c, ".yui-bubble__box")).not.toMatch(/max-height/);
    expect(extractBlock(c, ".yui-bubble__scroll")).toMatch(
      /max-height:\s*calc\(\s*var\(--yui-bubble-max-h, 34vh\)\s*-\s*var\(--yui-bubble-pad-top\)\s*-\s*var\(--yui-bubble-pad-bottom\)\s*\);/,
    );
    expect(extractBlock(c, ".yui-bubble.is-above-input .yui-bubble__box")).not.toMatch(
      /max-height/,
    );
    const message = read("../message/message-window.css");
    expect(
      extractBlock(message, ".yui-ui--message .yui-bubble.is-above-input .yui-bubble__scroll"),
    ).toMatch(
      /max-height:\s*calc\(\s*var\(--yui-bubble-max-h, 34vh\)\s*-\s*var\(--yui-bubble-pad-top\)\s*-\s*var\(--yui-bubble-pad-bottom\)\s*\);/,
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
  it("styles .yui-input as a 20px cloud-plate composer with a 1.5px cloud-line border and accent focus ring", () => {
    const css = read("surfaces.css");
    const block = extractBlock(css, ".yui-input");
    expect(block).toMatch(/border-radius:\s*var\(--yui-radius-composer\)/);
    expect(block).toMatch(/background:\s*var\(--yui-cloud-plate\)/);
    expect(block).toMatch(/border:\s*1\.5px solid var\(--yui-cloud-line\)/);

    const focused = extractBlock(css, ".yui-input:focus-within,\n.yui-input.is-dragover");
    expect(focused).toMatch(/border-color:\s*var\(--yui-accent\)/);
    expect(focused).toMatch(/0 0 0 1px var\(--yui-accent-soft\)/);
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
