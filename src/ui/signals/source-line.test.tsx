// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "../i18n";
import { SourceLine } from "./source-line-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("SourceLine", () => {
  beforeEach(() => setLocale("en"));
  afterEach(() => cleanup());

  it.each([
    ["urgent", "yui-signal-line--urgent", "Urgent signal"],
    ["batched", "yui-signal-line--batched", "Batched signal"],
  ] as const)("a %s line carries %s and the screen-reader class %s", (delivery, cls, spoken) => {
    const { container } = render(
      createElement(SourceLine, { delivery, source: "gh", text: "CI failed on main" }),
    );
    const el = container.firstElementChild as HTMLElement;

    expect(el.classList.contains("yui-signal-line")).toBe(true);
    expect(el.classList.contains(cls)).toBe(true);
    expect(el.querySelector(".yui-signal-line__dot")!.getAttribute("aria-hidden")).toBe("true");
    expect(el.querySelector(".yui-signal-line__class")!.textContent).toBe(spoken);
    expect(el.querySelector(".yui-signal-line__src")!.textContent).toBe("gh");
    expect(el.querySelector(".yui-signal-line__text")!.textContent).toBe("CI failed on main");
    expect(el.hasAttribute("title")).toBe(false);
  });
});
