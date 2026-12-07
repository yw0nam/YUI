// @vitest-environment jsdom
/**
 * local-access-section.test.tsx — Settings › Permissions › Local files and commands through its
 * facade: calm empty state, scope formatting, immediate take-back with focus movement, and live
 * snapshot updates ignoring stale revisions.
 */

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LocalAccessGrantRow, LocalAccessSnapshot } from "../../../../contract/local-access";
import { setLocale } from "../../../../ui/i18n";
import { createLocalAccessSection, type LocalAccessGrantsPort } from "./local-access-section";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: { unmount(): void }[] = [];

const settle = () => act(async () => {});

function fakeGrantsClient(initial: LocalAccessGrantRow[] = []) {
  const listeners = new Set<(snapshot: LocalAccessSnapshot) => void>();
  const unsub = vi.fn();
  const list = vi.fn(async () => initial);
  const takeBack = vi.fn(async (_id: string) => {});
  const takeBackAll = vi.fn(async () => {});
  const client: LocalAccessGrantsPort = {
    list,
    takeBack,
    takeBackAll,
    onSnapshot(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
        unsub();
      };
    },
  };
  return {
    client,
    list,
    takeBack,
    takeBackAll,
    unsub,
    emitSnapshot(snapshot: LocalAccessSnapshot) {
      act(() => {
        for (const cb of listeners) cb(snapshot);
      });
    },
  };
}

function mountSection(
  initial: LocalAccessGrantRow[] = [],
  names: Record<string, string> = { default: "Yui", mio: "Mio" },
) {
  const fake = fakeGrantsClient(initial);
  const renderSection = createLocalAccessSection({
    client: fake.client,
    presetName: (id) => names[id] ?? id,
  });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() => root.render(renderSection()));
  const handle = {
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
  mounted.push(handle);
  return { ...fake, host, unmount: handle.unmount };
}

afterEach(() => {
  for (const item of mounted.splice(0)) item.unmount();
  document.body.innerHTML = "";
  setLocale("en");
  vi.restoreAllMocks();
});

describe("createLocalAccessSection", () => {
  it("renders the calm empty state and hides Take back all when no grants are active", async () => {
    const { host } = mountSection([]);
    await settle();

    const heading = host.querySelector<HTMLHeadingElement>("h2.yui-sec__title");
    expect(heading?.textContent).toBe("Local files and commands");
    expect(heading?.tabIndex).toBe(-1);
    expect(host.querySelector(".yui-sec__note")?.textContent).toBe(
      "Shared or allowed for this session only. Quitting YUI clears every row.",
    );
    const takeBackAllBtn = host.querySelector<HTMLButtonElement>("button.yui-reset");
    expect(takeBackAllBtn?.textContent).toBe("Take back all");
    expect(takeBackAllBtn?.hidden).toBe(true);
    expect(host.querySelector(".yui-local-empty__title")?.textContent).toBe(
      "No local files or commands allowed in this session.",
    );
    expect(host.querySelector(".yui-local-empty__sub")?.textContent).toBe(
      "Drop a file onto her window to let her read it, or allow a folder when she asks.",
    );
  });

  it("formats each scope row with preset name, path, access label, and take-back button", async () => {
    const rows: LocalAccessGrantRow[] = [
      {
        id: "g-rw",
        preset_id: "default",
        name: "docs",
        display_path: "~/Desktop/docs",
        scope: "read_write",
      },
      {
        id: "g-drop",
        preset_id: "default",
        name: "Q4-Report",
        display_path: "~/Desktop/Q4-Report",
        scope: "read_dropped",
      },
      {
        id: "g-r",
        preset_id: "mio",
        name: "notes",
        display_path: "~/Documents/notes",
        scope: "read",
      },
      {
        id: "g-exec",
        preset_id: "default",
        name: "",
        display_path: "",
        scope: "exec",
      },
    ];
    const { host } = mountSection(rows);
    await settle();

    const rendered = [...host.querySelectorAll<HTMLElement>("[data-grant-id]")];
    expect(rendered).toHaveLength(4);
    expect(host.querySelector(".yui-local-empty")).toBeNull();
    expect(host.querySelector<HTMLButtonElement>("button.yui-reset")?.hidden).toBe(false);

    const summary = rendered.map((row) => ({
      id: row.dataset.grantId,
      label: row.querySelector(".yui-local-grant__label")?.textContent,
      sub: row.querySelector(".yui-local-grant__sub")?.textContent,
      path: row.querySelector(".yui-local-grant__path")?.textContent,
      buttonText: row.querySelector("button")?.textContent,
      buttonAria: row.querySelector("button")?.getAttribute("aria-label"),
    }));
    expect(summary).toEqual([
      {
        id: "g-rw",
        label: "docs · Yui",
        sub: "~/Desktop/docs · Read & edit",
        path: "~/Desktop/docs",
        buttonText: "Take back",
        buttonAria: "Take back docs",
      },
      {
        id: "g-drop",
        label: "Q4-Report · Yui",
        sub: "~/Desktop/Q4-Report · Read (dropped)",
        path: "~/Desktop/Q4-Report",
        buttonText: "Take back",
        buttonAria: "Take back Q4-Report",
      },
      {
        id: "g-r",
        label: "notes · Mio",
        sub: "~/Documents/notes · Read",
        path: "~/Documents/notes",
        buttonText: "Take back",
        buttonAria: "Take back notes",
      },
      {
        id: "g-exec",
        label: "Commands · Yui",
        sub: "Non-interactive commands · Your OS permissions",
        path: "Non-interactive commands",
        buttonText: "Take back",
        buttonAria: "Take back Commands",
      },
    ]);
  });

  it("removes a row immediately on Take back, hides Take back all below 2 rows, and moves focus", async () => {
    const rows: LocalAccessGrantRow[] = [
      { id: "g1", preset_id: "default", name: "docs", display_path: "~/docs", scope: "read_write" },
      { id: "g2", preset_id: "default", name: "src", display_path: "~/src", scope: "read" },
      { id: "g3", preset_id: "default", name: "tmp", display_path: "~/tmp", scope: "read_dropped" },
    ];
    const { host, takeBack } = mountSection(rows);
    await settle();

    const firstBtn = host.querySelector<HTMLButtonElement>('[data-grant-id="g1"] button');
    expect(firstBtn).not.toBeNull();
    act(() => {
      fireEvent.click(firstBtn!);
    });
    expect(takeBack).toHaveBeenCalledWith("g1");
    expect(
      [...host.querySelectorAll<HTMLElement>("[data-grant-id]")].map((r) => r.dataset.grantId),
    ).toEqual(["g2", "g3"]);
    expect(document.activeElement).toBe(
      host.querySelector<HTMLButtonElement>('[data-grant-id="g2"] button'),
    );
    expect(host.querySelector<HTMLButtonElement>("button.yui-reset")?.hidden).toBe(false);

    const lastBtn = host.querySelector<HTMLButtonElement>('[data-grant-id="g3"] button');
    expect(lastBtn).not.toBeNull();
    act(() => {
      fireEvent.click(lastBtn!);
    });
    expect(takeBack).toHaveBeenCalledWith("g3");
    expect(
      [...host.querySelectorAll<HTMLElement>("[data-grant-id]")].map((r) => r.dataset.grantId),
    ).toEqual(["g2"]);
    expect(document.activeElement).toBe(
      host.querySelector<HTMLButtonElement>('[data-grant-id="g2"] button'),
    );
    expect(host.querySelector<HTMLButtonElement>("button.yui-reset")?.hidden).toBe(true);

    const finalBtn = host.querySelector<HTMLButtonElement>('[data-grant-id="g2"] button');
    expect(finalBtn).not.toBeNull();
    act(() => {
      fireEvent.click(finalBtn!);
    });
    expect(takeBack).toHaveBeenCalledWith("g2");
    expect(host.querySelectorAll("[data-grant-id]")).toHaveLength(0);
    expect(host.querySelector(".yui-local-empty")).not.toBeNull();
    expect(document.activeElement).toBe(host.querySelector("h2.yui-sec__title"));
  });

  it("clears all rows immediately on Take back all and focuses the section heading", async () => {
    const rows: LocalAccessGrantRow[] = [
      { id: "g1", preset_id: "default", name: "docs", display_path: "~/docs", scope: "read" },
      { id: "g2", preset_id: "default", name: "", display_path: "", scope: "exec" },
    ];
    const { host, takeBackAll } = mountSection(rows);
    await settle();

    const allBtn = host.querySelector<HTMLButtonElement>("button.yui-reset");
    expect(allBtn).not.toBeNull();
    act(() => {
      fireEvent.click(allBtn!);
    });

    expect(takeBackAll).toHaveBeenCalledTimes(1);
    expect(host.querySelectorAll("[data-grant-id]")).toHaveLength(0);
    expect(allBtn?.hidden).toBe(true);
    expect(host.querySelector(".yui-local-empty")).not.toBeNull();
    expect(document.activeElement).toBe(host.querySelector("h2.yui-sec__title"));
  });

  it("applies live onSnapshot updates, ignores stale revisions, and unsubscribes on unmount", async () => {
    const { host, emitSnapshot, unsub, unmount } = mountSection([]);
    await settle();

    const rowA: LocalAccessGrantRow = {
      id: "a",
      preset_id: "default",
      name: "alpha",
      display_path: "~/alpha",
      scope: "read",
    };
    const rowB: LocalAccessGrantRow = {
      id: "b",
      preset_id: "mio",
      name: "beta",
      display_path: "~/beta",
      scope: "read_write",
    };

    emitSnapshot({ revision: 3, grants: [rowA, rowB] });
    expect(
      [...host.querySelectorAll<HTMLElement>("[data-grant-id]")].map((r) => r.dataset.grantId),
    ).toEqual(["a", "b"]);

    emitSnapshot({ revision: 2, grants: [] });
    expect(
      [...host.querySelectorAll<HTMLElement>("[data-grant-id]")].map((r) => r.dataset.grantId),
    ).toEqual(["a", "b"]);

    emitSnapshot({ revision: 4, grants: [rowB] });
    expect(
      [...host.querySelectorAll<HTMLElement>("[data-grant-id]")].map((r) => r.dataset.grantId),
    ).toEqual(["b"]);

    unmount();
    expect(unsub).toHaveBeenCalledTimes(1);
  });
});
