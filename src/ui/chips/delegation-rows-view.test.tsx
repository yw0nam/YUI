// @vitest-environment jsdom
/**
 * delegation-rows-view.test.tsx — the row DOM both the delegation chip and the settings panel
 * render: one row per item in running-first order, and the summary disclosure under a finished row.
 */

import { act, type ReactNode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { DelegationItem } from "../../io/chat/push/push-frames";
import { setLocale } from "../i18n";
import { DelegationRows } from "./delegation-rows-view";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = 1_789_365_900_000;

function running(id: string, startedAgoMs: number): DelegationItem {
  return { id, title: `work ${id}`, started_at: NOW - startedAgoMs, state: "running" };
}

function done(id: string, endedAgoMs: number): DelegationItem {
  return {
    id,
    title: `work ${id}`,
    started_at: NOW - endedAgoMs - 600_000,
    state: "done",
    ended_at: NOW - endedAgoMs,
  };
}

let container: HTMLElement | null = null;
let root: Root | null = null;

/** Renders into one root, reused across a test so a re-render keeps the row nodes React made. */
function render(element: ReactNode): HTMLElement {
  if (root === null) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  }
  act(() => root!.render(element));
  return container!;
}

/** Drives the disclosure's open set through click, as the settings history does. */
function Disclosure({
  items,
  now,
  open,
}: {
  items: DelegationItem[];
  now: number;
  open: Set<string>;
}) {
  const [, bump] = useState(0);
  return <DelegationRows items={items} now={now} open={open} onToggle={() => bump((n) => n + 1)} />;
}

afterEach(() => {
  if (root !== null) act(() => root!.unmount());
  root = null;
  container = null;
  document.body.innerHTML = "";
  setLocale("en");
});

describe("DelegationRows — the row DOM", () => {
  it("builds one row per item with its state, title, and time", () => {
    setLocale("ko");
    render(
      <DelegationRows items={[done("d-2", 12 * 60_000), running("d-1", 4 * 60_000)]} now={NOW} />,
    );

    const rows = [...container!.querySelectorAll<HTMLDivElement>(".yui-deleg__item")];
    expect(rows).toHaveLength(2);
    expect(rows[0]!.dataset.state).toBe("running");
    expect(rows[0]!.querySelector(".yui-deleg__item-title")!.textContent).toBe("work d-1");
    expect(rows[0]!.querySelector(".yui-deleg__item-time")!.textContent).toBe("4분");
    expect(rows[1]!.dataset.state).toBe("done");
    expect(rows[1]!.querySelector(".yui-deleg__item-time")!.textContent).toBe("끝남 · 12분 전");
  });

  it("replaces the previous rows instead of appending", () => {
    render(<DelegationRows items={[running("d-1", 60_000)]} now={NOW} />);
    render(<DelegationRows items={[running("d-2", 60_000)]} now={NOW} />);

    const rows = [...container!.querySelectorAll<HTMLDivElement>(".yui-deleg__item")];
    expect(rows.map((r) => r.querySelector(".yui-deleg__item-title")!.textContent)).toEqual([
      "work d-2",
    ]);
  });

  it("stamps the status on the row and leaves it off when the backend sent none", () => {
    render(
      <DelegationRows items={[{ ...done("d-1", 0), status: "error" }, done("d-2", 0)]} now={NOW} />,
    );

    const rows = [...container!.querySelectorAll<HTMLDivElement>(".yui-deleg__item")];
    expect(rows[0]!.dataset.status).toBe("error");
    expect(rows[1]!.dataset.status).toBeUndefined();
  });

  it("stamps unknown on the row and words its time as unverified", () => {
    setLocale("en");
    render(
      <DelegationRows items={[{ ...done("d-1", 9 * 60_000), status: "unknown" }]} now={NOW} />,
    );

    const row = container!.querySelector<HTMLDivElement>(".yui-deleg__item")!;
    expect(row.dataset.status).toBe("unknown");
    expect(row.querySelector(".yui-deleg__item-time")!.textContent).toBe(
      "Outcome unverified · 9m ago",
    );
  });

  describe("with a summary disclosure", () => {
    it("renders a done item with a summary as a closed disclosure button", () => {
      render(
        <DelegationRows
          items={[
            { ...done("d-1", 100_000), status: "ok", summary: "All three logs are under 10 MB." },
          ]}
          now={NOW}
          open={new Set<string>()}
          onToggle={() => {}}
        />,
      );

      const button = container!.querySelector<HTMLButtonElement>("button.yui-deleg__item--toggle");
      expect(button).not.toBeNull();
      expect(button!.getAttribute("aria-expanded")).toBe("false");
      expect(button!.querySelector(".yui-deleg__item-chev")).not.toBeNull();
      expect(container!.querySelector(".yui-deleg__summary")).toBeNull();
    });

    it("opens the summary and the duration on click, keeps focus on the row, and closes on the next", () => {
      const open = new Set<string>();
      const item = { ...done("d-1", 100_000), status: "ok" as const, summary: "All green." };
      render(<Disclosure items={[item]} now={NOW} open={open} />);

      const button = (): HTMLButtonElement =>
        container!.querySelector<HTMLButtonElement>("button.yui-deleg__item--toggle")!;
      // jsdom's click() skips the native focus-on-click, so emulate it.
      act(() => {
        button().focus();
        button().click();
      });

      expect(button().getAttribute("aria-expanded")).toBe("true");
      expect(container!.querySelector(".yui-deleg__summary-text")!.textContent).toBe("All green.");
      expect(container!.querySelector(".yui-deleg__summary-meta")!.textContent).toBe("Took 10m");
      expect(document.activeElement).toBe(button());

      act(() => button().click());

      expect(container!.querySelector(".yui-deleg__summary")).toBeNull();
      expect(open.size).toBe(0);
    });

    it("keeps focus on the open row across a re-render", () => {
      const open = new Set<string>();
      const item = { ...done("d-1", 100_000), status: "ok" as const, summary: "All green." };
      render(<Disclosure items={[item]} now={NOW} open={open} />);

      const first = container!.querySelector<HTMLButtonElement>("button.yui-deleg__item--toggle")!;
      // jsdom's click() skips the native focus-on-click, so emulate it.
      act(() => {
        first.focus();
        first.click();
      });
      expect(document.activeElement!.tagName).toBe("BUTTON");

      // A new running item lands before the done row, so its index changes.
      render(<Disclosure items={[running("d-2", 60_000), item]} now={NOW} open={open} />);

      const button = container!.querySelector<HTMLButtonElement>("button.yui-deleg__item");
      expect(button!.dataset.id).toBe("d-1");
      expect(document.activeElement).toBe(button);
      expect(button!.getAttribute("aria-expanded")).toBe("true");
    });

    it("keeps the same row node and its focus when a refresh renders the same items", () => {
      const items = [{ ...done("d-1", 100_000), status: "ok" as const, summary: "All green." }];
      render(<DelegationRows items={items} now={NOW} open={new Set()} onToggle={() => {}} />);
      const button = container!.querySelector<HTMLButtonElement>("button.yui-deleg__item")!;
      button.focus();

      render(<DelegationRows items={items} now={NOW} open={new Set()} onToggle={() => {}} />);

      expect(container!.querySelector("button.yui-deleg__item")).toBe(button);
      expect(document.activeElement).toBe(button);
    });

    it("leaves a running item, a done item without a summary, and one with an empty summary as plain rows", () => {
      render(
        <DelegationRows
          items={[
            running("d-1", 60_000),
            done("d-2", 60_000),
            { ...done("d-3", 60_000), summary: "" },
          ]}
          now={NOW}
          open={new Set<string>()}
          onToggle={() => {}}
        />,
      );

      const rows = [...container!.querySelectorAll(".yui-deleg__item")];
      expect(rows).toHaveLength(3);
      for (const row of rows) {
        expect(row.tagName).toBe("DIV");
        expect(row.classList.contains("yui-deleg__item--toggle")).toBe(false);
        expect(row.querySelector(".yui-deleg__item-chev")).toBeNull();
      }
    });
  });
});
