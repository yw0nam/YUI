// @vitest-environment jsdom
/**
 * local-access-section.test.tsx — Settings › Permissions › Local files and commands through its facade:
 * empty state, folder, file and command rows, post-resolve take-back with focus movement, failed take-back error,
 * and live snapshot feed updates.
 */

import { within } from "@testing-library/dom";
import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  AllCommandsRow,
  CommandAccessRow,
  FolderAccessRow,
  LocalAccessSnapshot,
} from "../../../../contract";
import { setLocale } from "../../../../ui/i18n";
import { createLocalAccessSection, type FolderAccessPort } from "./local-access-section";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Array<{ unmount(): void }> = [];

function fakeFolderAccessPort(
  initial: FolderAccessRow[] = [],
  revision = 1,
  commands: CommandAccessRow[] = [],
  allCommands: AllCommandsRow[] = [],
) {
  let current: LocalAccessSnapshot | null = {
    revision,
    folders: initial,
    commands,
    all_commands: allCommands,
  };
  const listeners = new Set<(snapshot: LocalAccessSnapshot) => void>();
  const unsub = vi.fn();
  const takeBack = vi.fn(async (_id: string) => {});
  const takeBackAll = vi.fn(async () => {});

  const client: FolderAccessPort = {
    snapshot: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        unsub();
      };
    },
    takeBack,
    takeBackAll,
  };

  return {
    client,
    takeBack,
    takeBackAll,
    unsub,
    emitSnapshot(snapshot: LocalAccessSnapshot) {
      current = snapshot;
      act(() => {
        for (const listener of listeners) listener(snapshot);
      });
    },
  };
}

function mountSection(
  initial: FolderAccessRow[] = [],
  names: Record<string, string> = { default: "Yui", mio: "Mio" },
  commands: CommandAccessRow[] = [],
  allCommands: AllCommandsRow[] = [],
) {
  const fake = fakeFolderAccessPort(initial, 1, commands, allCommands);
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
  return { ...fake, host, view: within(host), unmount: handle.unmount };
}

afterEach(() => {
  for (const item of mounted.splice(0)) item.unmount();
  document.body.innerHTML = "";
  setLocale("en");
  vi.restoreAllMocks();
});

describe("createLocalAccessSection", () => {
  it("renders the calm empty state and hides Take back all when no folder access is active", () => {
    const { host } = mountSection([]);

    const heading = host.querySelector<HTMLHeadingElement>("h2.yui-sec__title");
    expect(heading?.textContent).toBe("Local files and commands");
    expect(heading?.tabIndex).toBe(-1);
    expect(host.querySelector(".yui-sec__note")?.textContent).toBe(
      "Allowed for this session only. Quitting YUI clears them all.",
    );
    const takeBackAllBtn = within(host).queryAllByRole<HTMLButtonElement>("button", {
      hidden: true,
    })[0];
    expect(takeBackAllBtn?.textContent).toBe("Take back all");
    expect(takeBackAllBtn?.hidden).toBe(true);
    const empty = host.querySelector(".yui-local-empty");
    expect(empty?.tagName).toBe("P");
    expect(empty?.textContent).toBe(
      "No folders or commands allowed yet. Allow one when she asks, or drop a file onto her window.",
    );
    expect(host.querySelector(".yui-local-empty__title")).toBeNull();
    expect(host.querySelector(".yui-local-empty__sub")).toBeNull();
  });

  it.each<[string, FolderAccessRow[], AllCommandsRow[], string]>([
    ["nothing is allowed", [], [], "Files and commands · none allowed"],
    [
      "two folders are allowed",
      ["a1", "a2"].map((id) => ({
        id,
        preset_id: "default",
        name: id,
        display_path: `~/${id}`,
        kind: "folder",
        access: "read",
      })),
      [],
      "Files and commands · 2 allowed",
    ],
    [
      "all commands run",
      [],
      [{ id: "aa-1", preset_id: "default" }],
      "All commands run without asking",
    ],
  ])("tells on one closed caution row that %s", (_, folders, allCommands, title) => {
    const { host } = mountSection(folders, undefined, [], allCommands);

    const row = host.querySelector("details");
    expect([row?.open, row?.querySelector("summary")?.textContent]).toEqual([false, title]);
  });

  it("formats each read folder row with preset name, path, Read label, and Take back button", () => {
    const rows: FolderAccessRow[] = [
      {
        id: "access-1",
        preset_id: "default",
        name: "docs",
        display_path: "~/Desktop/docs",
        kind: "folder",
        access: "read",
      },
      {
        id: "access-2",
        preset_id: "mio",
        name: "notes",
        display_path: "~/Documents/notes",
        kind: "folder",
        access: "read",
      },
    ];
    const { host } = mountSection(rows);

    const rendered = [...host.querySelectorAll<HTMLElement>("[data-access-id]")];
    expect(rendered).toHaveLength(2);
    expect(host.querySelector(".yui-local-empty")).toBeNull();
    expect(
      within(host).getByRole<HTMLButtonElement>("button", { name: "Take back all" }).hidden,
    ).toBe(false);

    const summary = rendered.map((row) => ({
      id: row.dataset.accessId,
      label: row.querySelector(".yui-local-access__label")?.textContent,
      sub: row.querySelector(".yui-local-access__sub")?.textContent,
      path: row.querySelector(".yui-local-access__path")?.textContent,
      buttonText: row.querySelector("button")?.textContent,
      buttonAria: row.querySelector("button")?.getAttribute("aria-label"),
    }));
    expect(summary).toEqual([
      {
        id: "access-1",
        label: "docs · Yui",
        sub: "~/Desktop/docs · Read, subfolders included",
        path: "~/Desktop/docs",
        buttonText: "Take back",
        buttonAria: "Take back docs for Yui",
      },
      {
        id: "access-2",
        label: "notes · Mio",
        sub: "~/Documents/notes · Read, subfolders included",
        path: "~/Documents/notes",
        buttonText: "Take back",
        buttonAria: "Take back notes for Mio",
      },
    ]);
  });

  it("formats a read_dropped file row with its file path and Read (dropped) label", () => {
    const rows: FolderAccessRow[] = [
      {
        id: "drop-1",
        preset_id: "default",
        name: "notes.md",
        display_path: "~/Desktop/notes.md",
        kind: "file",
        access: "read_dropped",
      },
    ];
    const { host } = mountSection(rows);

    const row = host.querySelector<HTMLElement>('[data-access-id="drop-1"]');
    expect({
      label: row?.querySelector(".yui-local-access__label")?.textContent,
      sub: row?.querySelector(".yui-local-access__sub")?.textContent,
      path: row?.querySelector(".yui-local-access__path")?.textContent,
      buttonText: row?.querySelector("button")?.textContent,
      buttonAria: row?.querySelector("button")?.getAttribute("aria-label"),
    }).toEqual({
      label: "notes.md · Yui",
      sub: "~/Desktop/notes.md · Read (dropped)",
      path: "~/Desktop/notes.md",
      buttonText: "Take back",
      buttonAria: "Take back notes.md for Yui",
    });
  });

  it("formats a read_write folder row with Read & edit, subfolders included", () => {
    const rows: FolderAccessRow[] = [
      {
        id: "write-1",
        preset_id: "default",
        name: "docs",
        display_path: "~/Desktop/docs",
        kind: "folder",
        access: "read_write",
      },
    ];
    const { host } = mountSection(rows);

    const row = host.querySelector<HTMLElement>('[data-access-id="write-1"]');
    expect({
      label: row?.querySelector(".yui-local-access__label")?.textContent,
      sub: row?.querySelector(".yui-local-access__sub")?.textContent,
      path: row?.querySelector(".yui-local-access__path")?.textContent,
      buttonText: row?.querySelector("button")?.textContent,
      buttonAria: row?.querySelector("button")?.getAttribute("aria-label"),
    }).toEqual({
      label: "docs · Yui",
      sub: "~/Desktop/docs · Read & edit, subfolders included",
      path: "~/Desktop/docs",
      buttonText: "Take back",
      buttonAria: "Take back docs for Yui",
    });
  });

  it("keeps a row until takeBack resolves, then removes it, hides Take back all below 2 rows, and moves focus", async () => {
    const rows: FolderAccessRow[] = [
      {
        id: "a1",
        preset_id: "default",
        name: "docs",
        display_path: "~/docs",
        kind: "folder",
        access: "read",
      },
      {
        id: "a2",
        preset_id: "default",
        name: "src",
        display_path: "~/src",
        kind: "folder",
        access: "read",
      },
      {
        id: "a3",
        preset_id: "default",
        name: "tmp",
        display_path: "~/tmp",
        kind: "folder",
        access: "read",
      },
    ];
    const { host, takeBack } = mountSection(rows);
    let resolveFirst!: () => void;
    takeBack.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveFirst = resolve;
        }),
    );

    const firstBtn = host.querySelector<HTMLButtonElement>('[data-access-id="a1"] button');
    expect(firstBtn).not.toBeNull();
    act(() => void fireEvent.click(firstBtn!));

    expect(takeBack).toHaveBeenCalledWith("a1");
    expect(
      [...host.querySelectorAll<HTMLElement>("[data-access-id]")].map((r) => r.dataset.accessId),
    ).toEqual(["a1", "a2", "a3"]);

    await act(async () => {
      resolveFirst();
    });
    expect(
      [...host.querySelectorAll<HTMLElement>("[data-access-id]")].map((r) => r.dataset.accessId),
    ).toEqual(["a2", "a3"]);
    expect(document.activeElement).toBe(
      host.querySelector<HTMLButtonElement>('[data-access-id="a2"] button'),
    );
    expect(
      within(host).getByRole<HTMLButtonElement>("button", { name: "Take back all" }).hidden,
    ).toBe(false);

    const lastBtn = host.querySelector<HTMLButtonElement>('[data-access-id="a3"] button');
    expect(lastBtn).not.toBeNull();
    await act(async () => {
      fireEvent.click(lastBtn!);
    });
    expect(
      [...host.querySelectorAll<HTMLElement>("[data-access-id]")].map((r) => r.dataset.accessId),
    ).toEqual(["a2"]);
    expect(document.activeElement).toBe(
      host.querySelector<HTMLButtonElement>('[data-access-id="a2"] button'),
    );
    expect(
      within(host).queryAllByRole<HTMLButtonElement>("button", { hidden: true })[0]?.hidden,
    ).toBe(true);

    const finalBtn = host.querySelector<HTMLButtonElement>('[data-access-id="a2"] button');
    expect(finalBtn).not.toBeNull();
    await act(async () => {
      fireEvent.click(finalBtn!);
    });
    expect(host.querySelectorAll("[data-access-id]")).toHaveLength(0);
    expect(host.querySelector(".yui-local-empty")).not.toBeNull();
    expect(document.activeElement).toBe(host.querySelector("h2.yui-sec__title"));
  });

  it("keeps the row and shows an inline error when takeBack rejects", async () => {
    const rows: FolderAccessRow[] = [
      {
        id: "a1",
        preset_id: "default",
        name: "docs",
        display_path: "~/docs",
        kind: "folder",
        access: "read",
      },
    ];
    const { host, view, takeBack } = mountSection(rows);
    takeBack.mockRejectedValueOnce(new Error("ipc failed"));

    const btn = host.querySelector<HTMLButtonElement>('[data-access-id="a1"] button');
    expect(btn).not.toBeNull();
    await act(async () => {
      fireEvent.click(btn!);
    });

    expect(
      [...host.querySelectorAll<HTMLElement>("[data-access-id]")].map((r) => r.dataset.accessId),
    ).toEqual(["a1"]);
    const alert = view.getByRole("alert");
    expect(alert.textContent).toBe("Could not take back access. Try again.");
    expect(alert.classList.contains("yui-check__err")).toBe(true);
    expect(alert.classList.contains("yui-check__fade")).toBe(true);
  });

  it("clears all rows after takeBackAll resolves and focuses the section heading", async () => {
    const rows: FolderAccessRow[] = [
      {
        id: "a1",
        preset_id: "default",
        name: "docs",
        display_path: "~/docs",
        kind: "folder",
        access: "read",
      },
      {
        id: "a2",
        preset_id: "mio",
        name: "notes",
        display_path: "~/notes",
        kind: "folder",
        access: "read",
      },
    ];
    const { host, takeBackAll } = mountSection(rows);

    const allBtn = within(host).getByRole<HTMLButtonElement>("button", { name: "Take back all" });
    expect(allBtn).not.toBeNull();
    await act(async () => {
      fireEvent.click(allBtn!);
    });

    expect(takeBackAll).toHaveBeenCalledTimes(1);
    expect(host.querySelectorAll("[data-access-id]")).toHaveLength(0);
    expect(allBtn?.hidden).toBe(true);
    expect(host.querySelector(".yui-local-empty")).not.toBeNull();
    expect(document.activeElement).toBe(host.querySelector("h2.yui-sec__title"));
  });

  it("applies live snapshot updates from the feed and unsubscribes on unmount", () => {
    const { host, emitSnapshot, unsub, unmount } = mountSection([]);

    const rowA: FolderAccessRow = {
      id: "a",
      preset_id: "default",
      name: "alpha",
      display_path: "~/alpha",
      kind: "folder",
      access: "read",
    };
    const rowB: FolderAccessRow = {
      id: "b",
      preset_id: "mio",
      name: "beta",
      display_path: "~/beta",
      kind: "folder",
      access: "read",
    };

    emitSnapshot({ revision: 3, folders: [rowA, rowB], commands: [], all_commands: [] });
    expect(
      [...host.querySelectorAll<HTMLElement>("[data-access-id]")].map((r) => r.dataset.accessId),
    ).toEqual(["a", "b"]);

    emitSnapshot({ revision: 4, folders: [rowB], commands: [], all_commands: [] });
    expect(
      [...host.querySelectorAll<HTMLElement>("[data-access-id]")].map((r) => r.dataset.accessId),
    ).toEqual(["b"]);

    unmount();
    expect(unsub).toHaveBeenCalledTimes(1);
  });

  it("renders a command allowance row with mono label, sub-line and Take back aria, and calls takeBack", async () => {
    const commands: CommandAccessRow[] = [
      {
        id: "cmd-1",
        preset_id: "default",
        command: "pnpm vitest run --project unit",
        display_cwd: "~/Desktop/app",
      },
    ];
    const { host, takeBack } = mountSection([], { default: "Yui" }, commands);

    const row = host.querySelector<HTMLElement>('[data-access-id="cmd-1"]');
    expect(row).not.toBeNull();
    const cmdEl = row?.querySelector("code.yui-local-access__command");
    expect({
      command: cmdEl?.textContent,
      title: cmdEl?.getAttribute("title"),
      sub: row?.querySelector(".yui-local-access__sub")?.textContent,
      buttonText: row?.querySelector("button")?.textContent,
      buttonAria: row?.querySelector("button")?.getAttribute("aria-label"),
      takeBackAllHidden: within(host).queryAllByRole<HTMLButtonElement>("button", {
        hidden: true,
      })[0]?.hidden,
    }).toEqual({
      command: "pnpm vitest run --project unit",
      title: "pnpm vitest run --project unit",
      sub: "Yui · this exact command in ~/Desktop/app",
      buttonText: "Take back",
      buttonAria: "Take back pnpm vitest run --project unit for Yui",
      takeBackAllHidden: true,
    });

    const btn = row?.querySelector<HTMLButtonElement>("button");
    expect(btn).not.toBeNull();
    await act(async () => {
      fireEvent.click(btn!);
    });
    expect(takeBack).toHaveBeenCalledExactlyOnceWith("cmd-1");
    expect(host.querySelectorAll("[data-access-id]")).toHaveLength(0);
    expect(host.querySelector(".yui-local-empty")).not.toBeNull();
    expect(document.activeElement).toBe(host.querySelector("h2.yui-sec__title"));
  });

  it("shows Take back all when one folder row and one command row exist and clears both on click", async () => {
    const folders: FolderAccessRow[] = [
      {
        id: "f1",
        preset_id: "default",
        name: "docs",
        display_path: "~/Desktop/docs",
        kind: "folder",
        access: "read",
      },
    ];
    const commands: CommandAccessRow[] = [
      {
        id: "c1",
        preset_id: "default",
        command: "pnpm test",
        display_cwd: "~/Desktop/app",
      },
    ];
    const { host, takeBackAll } = mountSection(folders, { default: "Yui" }, commands);

    expect(
      [...host.querySelectorAll<HTMLElement>("[data-access-id]")].map((r) => r.dataset.accessId),
    ).toEqual(["f1", "c1"]);
    const allBtn = within(host).getByRole<HTMLButtonElement>("button", { name: "Take back all" });
    expect(allBtn?.hidden).toBe(false);

    await act(async () => {
      fireEvent.click(allBtn!);
    });
    expect(takeBackAll).toHaveBeenCalledTimes(1);
    expect(host.querySelectorAll("[data-access-id]")).toHaveLength(0);
    expect(allBtn?.hidden).toBe(true);
    expect(document.activeElement).toBe(host.querySelector("h2.yui-sec__title"));
  });

  it("lists all_commands rows first with preset name and scope, counts them for Take back all, and calls takeBack", async () => {
    const folders: FolderAccessRow[] = [
      {
        id: "f1",
        preset_id: "default",
        name: "docs",
        display_path: "~/Desktop/docs",
        kind: "folder",
        access: "read",
      },
    ];
    const allCommands: AllCommandsRow[] = [{ id: "aa-1", preset_id: "default" }];
    const { host, takeBack } = mountSection(folders, { default: "Yui" }, [], allCommands);

    expect(
      [...host.querySelectorAll<HTMLElement>("[data-access-id]")].map((r) => r.dataset.accessId),
    ).toEqual(["aa-1", "f1"]);
    expect(
      within(host).getByRole<HTMLButtonElement>("button", { name: "Take back all" }).hidden,
    ).toBe(false);

    const row = host.querySelector<HTMLElement>('[data-access-id="aa-1"]');
    expect(row).not.toBeNull();
    expect({
      label: row?.querySelector(".yui-local-access__label")?.textContent,
      sub: row?.querySelector(".yui-local-access__sub")?.textContent,
      buttonText: row?.querySelector("button")?.textContent,
      buttonAria: row?.querySelector("button")?.getAttribute("aria-label"),
    }).toEqual({
      label: "All commands · Yui",
      sub: "Any command in any folder, with your account's permissions · file tools still ask, but commands can reach any file",
      buttonText: "Take back",
      buttonAria: "Take back All commands for Yui",
    });

    const btn = row?.querySelector<HTMLButtonElement>("button");
    expect(btn).not.toBeNull();
    await act(async () => {
      fireEvent.click(btn!);
    });
    expect(takeBack).toHaveBeenCalledExactlyOnceWith("aa-1");
    expect(
      [...host.querySelectorAll<HTMLElement>("[data-access-id]")].map((r) => r.dataset.accessId),
    ).toEqual(["f1"]);
    expect(document.activeElement).toBe(
      host.querySelector<HTMLButtonElement>('[data-access-id="f1"] button'),
    );
  });

  it("shows the allow-all error message when taking back an all_commands row rejects", async () => {
    const allCommands: AllCommandsRow[] = [{ id: "aa-1", preset_id: "default" }];
    const { host, view, takeBack } = mountSection([], { default: "Yui" }, [], allCommands);
    takeBack.mockRejectedValueOnce(new Error("ipc failed"));

    const btn = host.querySelector<HTMLButtonElement>('[data-access-id="aa-1"] button');
    expect(btn).not.toBeNull();
    await act(async () => {
      fireEvent.click(btn!);
    });

    expect(view.getByRole("alert").textContent).toBe(
      "Could not take back access. All commands is still on for Yui. Try again, or quit YUI to clear it.",
    );
  });
});
