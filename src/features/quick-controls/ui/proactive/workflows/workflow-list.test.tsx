// @vitest-environment jsdom
/** workflow-list.test.tsx — the workflows row's open list: fire flash, add form, delete confirm and timers. */

import { fireEvent, within } from "@testing-library/react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Logger } from "../../../../../logger";
import {
  createWorkflowSettings,
  type WorkflowEntry,
} from "../../../../../settings/backend/workflow-settings";
import { useSnapshot } from "../../../../../ui/use-snapshot/use-snapshot";
import { WorkflowList } from "./workflow-list";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];
const WORKFLOW = { label: "Morning digest", url: "https://example.com/hook" };

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function makeLog(): Logger {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

function Harness({
  store,
  log,
}: {
  store: ReturnType<typeof createWorkflowSettings>;
  log: Logger;
}) {
  const { entries } = useSnapshot(store.get, store.subscribe);
  return <WorkflowList entries={entries} store={store} log={log} />;
}

function build() {
  const store = createWorkflowSettings();
  const log = makeLog();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      <div className="yui-group">
        <Harness store={store} log={log} />
      </div>,
    ),
  );
  return { el: host, store, log };
}

function addWorkflow(
  store: ReturnType<typeof createWorkflowSettings>,
  entry: { label: string; url: string } = WORKFLOW,
) {
  act(() => {
    store.addWorkflow(entry);
  });
  return store.get().entries.at(-1)! as WorkflowEntry;
}

describe("WorkflowList — the row's open list", () => {
  it("renders one row per entry with fire and delete actions", () => {
    const { el, store } = build();
    expect(el.querySelectorAll(".yui-wf")).toHaveLength(0);

    addWorkflow(store);
    addWorkflow(store, { label: "Deploy notify", url: "https://example.com/deploy" });

    expect(el.querySelectorAll(".yui-wf")).toHaveLength(2);
    expect(el.querySelector(".yui-wf__name")?.textContent).toBe("Morning digest");
    expect(el.querySelector(".yui-wf__fire")?.getAttribute("aria-label")).toBe(
      "Fire Morning digest",
    );
    expect(el.querySelector(".yui-wf__delete")?.getAttribute("aria-label")).toBe(
      "Delete Morning digest",
    );
  });

  it("posts without reading the response body and shows success feedback", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
    }));
    const fetchFn = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetchFn);
    const { el, store } = build();
    addWorkflow(store);
    const fire = el.querySelector<HTMLButtonElement>(".yui-wf__fire");
    expect(fire).not.toBeNull();
    if (!fire) return;

    fireEvent.click(fire);
    await act(async () => {
      await Promise.resolve();
    });

    const row = el.querySelector(".yui-wf")!;
    expect(row.classList.contains("yui-wf--fired-ok")).toBe(true);
    expect(fetchFn).toHaveBeenCalledWith(
      WORKFLOW.url,
      expect.objectContaining({ method: "POST", body: "{}" }),
    );
    expect(fetchFn.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);

    // WCAG 2.3.3: reduced motion does not shorten the confirmation's hold.
    act(() => {
      vi.advanceTimersByTime(1499);
    });
    expect(row.classList.contains("yui-wf--fired-ok")).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(row.classList.contains("yui-wf--fired-ok")).toBe(false);
  });

  it("logs an HTTP error status and shows error feedback", async () => {
    const fetchFn = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    vi.stubGlobal("fetch", fetchFn);
    const { el, store, log } = build();
    const entry = addWorkflow(store);
    const fire = el.querySelector<HTMLButtonElement>(".yui-wf__fire");
    expect(fire).not.toBeNull();
    if (!fire) return;

    fireEvent.click(fire);
    await act(async () => {
      await Promise.resolve();
    });

    expect(el.querySelector(".yui-wf")?.classList.contains("yui-wf--fired-err")).toBe(true);
    expect(log.debug).toHaveBeenCalledWith("workflow_fire_failed", {
      id: entry.id,
      status: 500,
    });
  });

  it("logs a rejected post and shows error feedback", async () => {
    const fetchFn = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", fetchFn);
    const { el, store, log } = build();
    const entry = addWorkflow(store);
    const fire = el.querySelector<HTMLButtonElement>(".yui-wf__fire");
    expect(fire).not.toBeNull();
    if (!fire) return;

    fireEvent.click(fire);
    await act(async () => {
      await Promise.resolve();
    });

    expect(el.querySelector(".yui-wf")?.classList.contains("yui-wf--fired-err")).toBe(true);
    expect(log.debug).toHaveBeenCalledWith("workflow_fire_failed", {
      id: entry.id,
      error: "Error: offline",
    });
  });

  it("keeps a fired row, its button and its flash when another entry is added", async () => {
    const fetchFn = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetchFn);
    const { el, store } = build();
    addWorkflow(store);
    const row = el.querySelector<HTMLElement>(".yui-wf");
    const fire = row?.querySelector<HTMLButtonElement>(".yui-wf__fire");
    expect(row).not.toBeNull();
    if (!row || !fire) return;
    fireEvent.click(fire);
    await act(async () => {
      await Promise.resolve();
    });
    expect(row.classList.contains("yui-wf--fired-ok")).toBe(true);

    addWorkflow(store, { label: "Other", url: "https://example.com/other" });

    expect(el.querySelectorAll(".yui-wf")).toHaveLength(2);
    expect(el.querySelector(".yui-wf")).toBe(row);
    expect(row.querySelector(".yui-wf__fire")).toBe(fire);
    expect(row.classList.contains("yui-wf--fired-ok")).toBe(true);
    fireEvent.click(fire);
    expect(fetchFn).toHaveBeenLastCalledWith(WORKFLOW.url, expect.anything());
  });

  it("opens the form on Add workflow, with focus on Label", () => {
    const { el } = build();
    const open = within(el).getByRole("button", { name: "Add workflow" });

    expect(open.textContent).toBe("Add workflow");
    fireEvent.click(open);

    expect(el.querySelector("#yui-wf-label")).not.toBeNull();
    expect(el.querySelector("#yui-wf-url")).not.toBeNull();
    expect(document.activeElement).toBe(el.querySelector("#yui-wf-label"));
  });

  it("validates the URL, adds the workflow, and focuses the add row again", () => {
    const { el, store } = build();
    const open = within(el).getByRole("button", { name: "Add workflow" });
    fireEvent.click(open);
    const label = el.querySelector<HTMLInputElement>("#yui-wf-label");
    const url = el.querySelector<HTMLInputElement>("#yui-wf-url");
    expect(url).not.toBeNull();
    if (!label || !url) return;

    fireEvent.change(label, { target: { value: "Morning digest" } });
    const add = within(el.querySelector<HTMLElement>(".yui-wf-form")!).getByRole("button", {
      name: "Add",
    }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);

    fireEvent.change(url, { target: { value: "not-a-url" } });
    expect(url.closest(".yui-row")?.classList.contains("is-invalid")).toBe(true);
    expect(add.disabled).toBe(true);

    fireEvent.change(url, { target: { value: WORKFLOW.url } });
    expect(url.closest(".yui-row")?.classList.contains("is-invalid")).toBe(false);
    expect(add.disabled).toBe(false);

    fireEvent.click(add);

    expect(store.get().entries).toHaveLength(1);
    expect(store.get().entries[0]).toMatchObject(WORKFLOW);
    expect(el.querySelector("#yui-wf-label")).toBeNull();
    const again = within(el).getByRole("button", { name: "Add workflow" });
    expect(again.textContent).toBe("Add workflow");
    expect(document.activeElement).toBe(again);
  });

  it("closes the form on Cancel and focuses the add row again", () => {
    const { el, store } = build();
    const open = within(el).getByRole("button", { name: "Add workflow" });
    fireEvent.click(open);
    const label = el.querySelector<HTMLInputElement>("#yui-wf-label");
    fireEvent.change(label!, { target: { value: "Morning digest" } });
    const form = el.querySelector<HTMLElement>(".yui-wf-form");
    expect(form).not.toBeNull();
    if (!form) return;

    fireEvent.click(within(form).getByRole("button", { name: "Cancel" }));

    expect(el.querySelector("#yui-wf-label")).toBeNull();
    const again = within(el).getByRole("button", { name: "Add workflow" });
    expect(document.activeElement).toBe(again);
    expect(store.get().entries).toEqual([]);
    fireEvent.click(again);
    expect(el.querySelector<HTMLInputElement>("#yui-wf-label")?.value).toBe("");
  });

  it("opens an inline delete confirm with focus on Cancel, and removes the entry on Delete", () => {
    const { el, store } = build();
    addWorkflow(store);
    const del = el.querySelector<HTMLButtonElement>(".yui-wf__delete");
    expect(del).not.toBeNull();
    if (!del) return;

    fireEvent.click(del);
    const confirm = el.querySelector<HTMLElement>(".yui-confirm");
    expect(confirm).not.toBeNull();
    if (!confirm) return;
    expect(del.hidden).toBe(true);
    expect(document.activeElement).toBe(within(confirm).getByRole("button", { name: "Cancel" }));

    fireEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(el.querySelector(".yui-confirm")).toBeNull();
    expect(del.hidden).toBe(false);
    expect(document.activeElement).toBe(del);

    fireEvent.click(del);
    const reopened = el.querySelector<HTMLElement>(".yui-confirm");
    expect(reopened).not.toBeNull();
    if (!reopened) return;
    fireEvent.click(within(reopened).getByRole("button", { name: "Delete" }));

    expect(store.get().entries).toEqual([]);
    expect(el.querySelector(".yui-wf")).toBeNull();
  });

  it("schedules no flash timer when a fired workflow settles after dispose", async () => {
    vi.useFakeTimers();
    let settle: (value: unknown) => void = () => {};
    const fetchFn = vi.fn(
      () =>
        new Promise((resolve) => {
          settle = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetchFn);
    const { el, store } = build();
    addWorkflow(store);
    const fire = el.querySelector<HTMLButtonElement>(".yui-wf__fire");
    expect(fire).not.toBeNull();
    if (!fire) return;

    fireEvent.click(fire);
    act(() => {
      for (const root of roots.splice(0)) root.unmount();
    });
    await act(async () => {
      settle({});
      await Promise.resolve();
    });

    expect(vi.getTimerCount()).toBe(0);
  });
});
