// @vitest-environment jsdom
import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  hoverTip,
  keyboardFocus,
  shownTip,
} from "../../../../ui/controls/tooltip/tip-test-helpers";
import { type ArtifactWindowView, createArtifactWindowView } from "./artifact-window-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const writeText = vi.fn(async (_text: string) => {});
Object.defineProperty(navigator, "clipboard", {
  configurable: true,
  value: { writeText },
});

const views: Array<{ dispose(): void }> = [];
function mountView(opts?: { startDragging?: () => void }) {
  const mount = document.createElement("div");
  document.body.appendChild(mount);
  let view!: ArtifactWindowView;
  act(() => {
    view = createArtifactWindowView({
      mount,
      startDragging: opts?.startDragging ?? vi.fn(),
    });
  });
  views.push(view);
  return { mount, view };
}

afterEach(() => {
  act(() => {
    while (views.length) views.pop()?.dispose();
  });
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("createArtifactWindowView", () => {
  it("renders markdown safely: escapes raw HTML, strips images, and turns only allowed https links into buttons", () => {
    const { mount, view } = mountView();
    const onOpenLink = vi.fn();
    view.onOpenLink(onOpenLink);

    act(() => {
      view.show({
        id: "art-1",
        title: "Safety",
        kind: "markdown",
        content:
          "Hello <script>alert(1)</script> ![x](https://evil.example/a.png) [ok](https://example.com/ok) [bad](javascript:alert(2)) [http](http://example.com)",
        shownAt: 1000,
        updated: false,
        version: 1,
        generation: 1,
        name: "Haneul",
        links: [{ id: "l0", url: "https://example.com/ok" }],
      });
    });

    expect(mount.querySelector("script")).toBeNull();
    expect(mount.querySelector("img")).toBeNull();
    expect(mount.querySelector("a[href]")).toBeNull();
    expect(mount.textContent).toContain("<script>alert(1)</script>");

    const btn = mount.querySelector<HTMLButtonElement>("[data-artifact-link-id='l0']");
    expect(btn).not.toBeNull();
    btn?.click();
    expect(onOpenLink).toHaveBeenCalledExactlyOnceWith(1, 1, "l0");
  });

  it.each([
    ["html", undefined, false, "Haneul·12:34"],
    ["markdown", undefined, false, "Haneul·12:34"],
    ["code", "sql", false, "sqlHaneul·12:34"],
    ["markdown", undefined, true, "Haneul·Updated · 12:34"],
  ] as const)("heads %s in %s, updated %s, with who showed it and when", (kind, language, updated, meta) => {
    const { mount, view } = mountView();
    act(() => {
      view.show({
        id: "n1",
        title: "Note",
        kind,
        language,
        content: "one\ntwo",
        shownAt: new Date(2026, 0, 2, 12, 34).getTime(),
        updated,
        version: 1,
        generation: 1,
        name: "Haneul",
        links: [],
      });
    });
    expect(mount.querySelector(".yui-artifact__meta")?.textContent).toBe(meta);
    expect(mount.textContent).not.toContain("2 lines");
  });

  it("uses fixed token spans for known code languages and plain code for unknown ones", () => {
    const { mount, view } = mountView();
    act(() => {
      view.show({
        id: "c1",
        title: "Query",
        kind: "code",
        language: "sql",
        content: "SELECT 1 -- note",
        shownAt: 1000,
        updated: false,
        version: 1,
        generation: 1,
        name: "Haneul",
        links: [],
      });
    });
    expect(mount.querySelectorAll(".yui-art-tok--kw").length).toBeGreaterThan(0);
    expect(mount.querySelectorAll(".yui-art-tok--cmt").length).toBeGreaterThan(0);

    act(() => {
      view.show({
        id: "c2",
        title: "Raw",
        kind: "code",
        language: "unknownlang",
        content: "SELECT 1 -- note",
        shownAt: 1000,
        updated: false,
        version: 2,
        generation: 1,
        name: "Haneul",
        links: [],
      });
    });
    expect(mount.querySelectorAll(".yui-art-tok--kw")).toHaveLength(0);
  });

  it("swaps the copy icon only when copyText resolves true and announces copy", async () => {
    const { mount, view } = mountView();
    act(() => {
      view.show({
        id: "a1",
        title: "Note",
        kind: "text",
        content: "copy me",
        shownAt: 1000,
        updated: false,
        version: 1,
        generation: 1,
        name: "Haneul",
        links: [],
      });
    });
    const copyBtn = mount.querySelector<HTMLButtonElement>(".yui-artifact__copy");
    const live = mount.querySelector<HTMLElement>("[role='status']");
    expect(copyBtn).not.toBeNull();
    expect(live).not.toBeNull();

    writeText.mockRejectedValueOnce(new Error("clipboard denied"));
    await act(async () => {
      copyBtn!.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(copyBtn!.classList.contains("is-copied")).toBe(false);

    writeText.mockResolvedValueOnce(undefined);
    await act(async () => {
      copyBtn!.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(copyBtn!.classList.contains("is-copied")).toBe(true);
    expect(live!.textContent).not.toBe("");
  });

  it("preserves scroll position on in-place updates and closes on Escape", () => {
    const { mount, view } = mountView();
    const onClose = vi.fn();
    view.onClose(onClose);

    act(() => {
      view.show({
        id: "b1",
        title: "Briefing",
        kind: "markdown",
        content: "line\n\n".repeat(40),
        shownAt: 1000,
        updated: false,
        version: 1,
        generation: 1,
        name: "Haneul",
        links: [],
      });
    });
    const body = mount.querySelector<HTMLElement>(".yui-artifact__body");
    expect(body).not.toBeNull();
    body!.scrollTop = 180;

    act(() => {
      view.show({
        id: "b1",
        title: "Briefing",
        kind: "markdown",
        content: "updated\n\n".repeat(40),
        shownAt: 2000,
        updated: true,
        version: 2,
        generation: 1,
        name: "Haneul",
        links: [],
      });
    });
    expect(body!.scrollTop).toBe(180);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onClose).toHaveBeenCalledExactlyOnceWith(1);
  });

  it("strips non-checkbox inputs and neutralizes data: links in markdown", () => {
    const { mount, view } = mountView();
    act(() => {
      view.show({
        id: "s2",
        title: "Sanitize",
        kind: "markdown",
        content:
          '<input type="text" value="x"> [d](data:text/html,<script>1</script>) [x](https://a.example)',
        shownAt: 1000,
        updated: false,
        version: 1,
        generation: 1,
        name: "Haneul",
        links: [{ id: "l0", url: "https://a.example/" }],
      });
    });
    expect(mount.querySelector("input[type='text']")).toBeNull();
    expect(mount.querySelector("a[href]")).toBeNull();
    expect(mount.querySelector("[data-artifact-link-id='l0']")).not.toBeNull();
  });

  it("draws an HTML report, opens its links, copies its text and starts at the top when the kind changes", async () => {
    const { mount, view } = mountView();
    const onOpenLink = vi.fn();
    view.onOpenLink(onOpenLink);
    const base = {
      id: "r1",
      title: "Day",
      shownAt: 1000,
      generation: 1,
      name: "Haneul",
      links: [],
    };
    act(() => {
      view.show({ ...base, kind: "markdown", content: "# Old", updated: false, version: 1 });
    });
    const body = mount.querySelector<HTMLElement>(".yui-artifact__body");
    if (body) body.scrollTop = 80;
    act(() => {
      view.show({
        ...base,
        kind: "html",
        content: '<p>Late</p><script>1</script><a href="https://example.com/ok">more</a>',
        updated: true,
        version: 2,
        links: [{ id: "l0", url: "https://example.com/ok" }],
      });
    });
    expect(body?.scrollTop).toBe(0);
    expect(mount.querySelector("script")).toBeNull();
    mount.querySelector<HTMLButtonElement>("[data-artifact-link-id='l0']")?.click();
    expect(onOpenLink).toHaveBeenCalledExactlyOnceWith(1, 2, "l0");
    await act(async () => {
      mount.querySelector<HTMLButtonElement>(".yui-artifact__copy")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledWith("Late\nmore");
  });

  it("tips the close button through the shared tooltip, dismisses it on Escape before closing, and closes it on view.close", () => {
    vi.useFakeTimers();
    const { mount, view } = mountView();
    const onClose = vi.fn();
    view.onClose(onClose);

    act(() => {
      view.show({
        id: "t1",
        title: "Tip test",
        kind: "text",
        content: "hello",
        shownAt: 1000,
        updated: false,
        version: 1,
        generation: 1,
        name: "Haneul",
        links: [],
      });
    });

    const closeBtn = mount.querySelector<HTMLButtonElement>('[aria-label="Close"]')!;
    expect(closeBtn.hasAttribute("title")).toBe(false);

    keyboardFocus(closeBtn);
    expect(shownTip()).toBe("Close");
    expect(closeBtn.getAttribute("aria-describedby")).toBe("yui-hint-tip");

    act(() => {
      fireEvent.keyDown(closeBtn, { key: "Escape" });
      vi.advanceTimersByTime(1);
    });
    expect(shownTip()).toBeUndefined();
    expect(onClose).not.toHaveBeenCalled();

    hoverTip(closeBtn);
    act(() => vi.advanceTimersByTime(150));
    expect(shownTip()).toBe("Close");

    act(() => view.close(1));
    act(() => vi.advanceTimersByTime(1));
    expect(shownTip()).toBeUndefined();
  });
});
