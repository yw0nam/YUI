// @vitest-environment jsdom
/**
 * Spike #2272 (throwaway): commits and render time for the settings panel and the Threads window,
 * measured through React's <Profiler onRender>. mountReactRoot is replaced with the same mount
 * wrapped in one Profiler, so every root a facade mounts reports its commits.
 */

import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterAll, afterEach, beforeEach, describe, it, vi } from "vitest";

const profiler = vi.hoisted(() => ({
  log: [] as { id: string; phase: string; duration: number }[],
}));

vi.mock("../../src/ui/react-root/mount-react-root", async () => {
  const { createElement, Profiler } = await import("react");
  const { flushSync } = await import("react-dom");
  const { createRoot } = await import("react-dom/client");
  return {
    mountReactRoot(el: Element, element: unknown, options: { name: string }) {
      const root = createRoot(el);
      flushSync(() =>
        root.render(
          createElement(
            Profiler,
            {
              id: options.name,
              onRender: (id: string, phase: string, duration: number) => {
                profiler.log.push({ id, phase, duration });
              },
            },
            element,
          ),
        ),
      );
      return { unmount: () => root.unmount() };
    },
  };
});

vi.mock("../../src/ui/quick-controls/controls.css", () => ({}));
vi.mock("../../src/ui/quick-controls/settings-window.css", () => ({}));

import type { Thread, ThreadsSnapshot } from "../../src/contract";
import { createVadSettings } from "../../src/settings/voice/vad-settings";
import { setLocale } from "../../src/ui/i18n";
import { createQuickControls } from "../../src/ui/quick-controls/quick-controls";
import { defaultQcArgs } from "../../src/ui/quick-controls/test-helpers";
import { createThreadsView, type ThreadsView } from "../../src/ui/threads/window/threads-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const results: Record<string, { commits: number; duration: number }> = {};

function reset(): void {
  profiler.log.length = 0;
}

function take(): { commits: number; duration: number } {
  const commits = profiler.log.length;
  const duration = profiler.log.reduce((sum, e) => sum + e.duration, 0);
  reset();
  return { commits: Math.round(commits * 100) / 100, duration: Math.round(duration * 100) / 100 };
}

afterAll(() => {
  const flag = process.env.YUI_REACT_COMPILER === "1" ? "compiler" : "baseline";
  writeFileSync(
    resolve(`.any-subagent/spike-2272/render-counts-${flag}.json`),
    `${JSON.stringify({ flag, results }, null, 2)}\n`,
  );
});

beforeEach(() => {
  setLocale("ko");
  let rafId = 0;
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
    cb(0);
    return ++rafId;
  });
  vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  reset();
  document.body.innerHTML = "";
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function thread(id: string, source: string, updated_at: number): Thread {
  return {
    id,
    source,
    title: id,
    state: "input-required",
    entries: [{ role: "agent", text: "Done.", at: updated_at }],
    created_at: 0,
    updated_at,
    entry_count: 0,
  };
}
const snapshot = (revision: number, threads: Thread[]): ThreadsSnapshot => ({ revision, threads });

describe("render counts", () => {
  it("settings panel: open, 5 tab switches, 10 typed characters", () => {
    const mount = document.createElement("div");
    document.body.appendChild(mount);
    reset();
    const qc = createQuickControls({ ...defaultQcArgs(mount), vad: createVadSettings() });
    act(() => qc.open());
    results["settings/open"] = take();

    const tabIds = ["voice", "body", "together", "listening", "general"];
    for (const id of tabIds) {
      act(() => {
        qc.el.querySelector<HTMLButtonElement>(`#yui-tab-${id}`)?.click();
      });
    }
    results["settings/5-tab-switches"] = take();

    const field = qc.el.querySelector<HTMLInputElement>("#yui-user-name")!;
    for (let i = 0; i < 10; i++) {
      act(() => {
        field.value += "a";
        fireEvent.input(field);
      });
    }
    results["settings/type-10-chars"] = take();
    act(() => qc.dispose());
  });

  it("threads window: open, 3 thread selections", () => {
    const mount = document.createElement("div");
    document.body.appendChild(mount);
    const attached: never[] = [];
    const el = document.createElement("div");
    el.innerHTML =
      '<div class="yui-threads__panes"><nav></nav></div><div class="xterm"><textarea></textarea></div>';
    const body = {
      el,
      list: el.querySelector("nav")!,
      head: () => ({ count: "", waiting: false }),
      hasSelection: () => false,
      focusList() {},
      focusRail() {},
      move() {},
      shown() {},
      dispose() {},
    };
    const view: ThreadsView = createThreadsView({
      terminal: () => body,
      mount,
      now: () => 0,
      onRead() {},
      onClose() {},
      listCollapsed: false,
      onListCollapsed() {},
      listWidth: null,
      onListWidth() {},
      resize: { start() {}, move() {}, end() {} },
      onTurnsLevel() {},
      // A stable snapshot: a fresh array per call makes useSyncExternalStore re-render forever.
      attached: { get: () => attached, subscribe: () => () => {} },
      onAttach() {},
    });
    act(() =>
      view.update(
        snapshot(1, [thread("t1", "codex", 3), thread("t2", "codex", 2), thread("t3", "codex", 1)]),
      ),
    );
    reset();
    act(() => {
      void view.open(null);
    });
    results["threads/open"] = take();

    for (const id of ["t1", "t2", "t3"]) {
      act(() => {
        fireEvent.click(document.querySelector<HTMLElement>(`[data-id="${id}"]`)!);
      });
    }
    results["threads/3-selections"] = take();
    act(() => view.dispose());
  });
});
