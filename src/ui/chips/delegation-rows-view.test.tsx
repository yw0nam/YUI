// @vitest-environment jsdom
/**
 * delegation-rows-view.test.tsx — the row DOM both the delegation chip and the settings panel
 * render: one row per item in running-first order, and the summary disclosure under a finished row.
 */

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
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

/** Rows in DOM order, looked up by their title. */
function rows(): HTMLElement[] {
  return screen
    .getAllByText(/^work /)
    .map((title) => title.closest<HTMLElement>(".yui-deleg__item")!);
}

/** Owns the open set as the settings history does, so a re-render keeps the open rows. */
function Disclosure({ items, now }: { items: DelegationItem[]; now: number }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  return (
    <DelegationRows
      items={items}
      now={now}
      open={open}
      onToggle={(id) =>
        setOpen((prev) => {
          const next = new Set(prev);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        })
      }
    />
  );
}

afterEach(() => {
  act(() => cleanup());
  setLocale("en");
});

describe("DelegationRows — the row DOM", () => {
  it("builds one row per item with its state, title, and time", () => {
    setLocale("ko");
    render(
      <DelegationRows items={[done("d-2", 12 * 60_000), running("d-1", 4 * 60_000)]} now={NOW} />,
    );

    const [first, second] = rows();
    expect(rows()).toHaveLength(2);
    expect(first!.dataset.state).toBe("running");
    expect(within(first!).getByText("work d-1")).toBeTruthy();
    expect(within(first!).getByText("4분")).toBeTruthy();
    expect(second!.dataset.state).toBe("done");
    expect(within(second!).getByText("끝남 · 12분 전")).toBeTruthy();
  });

  it("replaces the previous rows instead of appending", () => {
    const { rerender } = render(<DelegationRows items={[running("d-1", 60_000)]} now={NOW} />);
    rerender(<DelegationRows items={[running("d-2", 60_000)]} now={NOW} />);

    expect(rows().map((row) => within(row).getByText(/^work /).textContent)).toEqual(["work d-2"]);
  });

  it("stamps the status on the row and leaves it off when the backend sent none", () => {
    render(
      <DelegationRows items={[{ ...done("d-1", 0), status: "error" }, done("d-2", 0)]} now={NOW} />,
    );

    const [first, second] = rows();
    expect(first!.dataset.status).toBe("error");
    expect(second!.dataset.status).toBeUndefined();
  });

  it("stamps unknown on the row and words its time as unverified", () => {
    setLocale("en");
    render(
      <DelegationRows items={[{ ...done("d-1", 9 * 60_000), status: "unknown" }]} now={NOW} />,
    );

    const row = rows()[0]!;
    expect(row.dataset.status).toBe("unknown");
    expect(within(row).getByText("Outcome unverified · 9m ago")).toBeTruthy();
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

      const button = screen.getByRole("button", { expanded: false });
      expect(button).not.toBeNull();
      expect(button.getAttribute("aria-expanded")).toBe("false");
      expect(button.getElementsByClassName("yui-deleg__item-chev")).toHaveLength(1);
      expect(screen.queryByRole("region")).toBeNull();
    });

    it("opens the summary and the duration on click, keeps focus on the row, and closes on the next", () => {
      const item = { ...done("d-1", 100_000), status: "ok" as const, summary: "All green." };
      render(<Disclosure items={[item]} now={NOW} />);

      const button = screen.getByRole("button", { expanded: false });
      // jsdom's click() skips the native focus-on-click, so emulate it.
      act(() => button.focus());
      fireEvent.click(button);

      expect(screen.getByRole("button", { expanded: true })).toBeTruthy();
      const region = screen.getByRole("region");
      expect(within(region).getByText("All green.")).toBeTruthy();
      expect(within(region).getByText("Took 10m")).toBeTruthy();
      expect(document.activeElement).toBe(button);

      fireEvent.click(button);

      expect(screen.queryByRole("region")).toBeNull();
      expect(button.getAttribute("aria-expanded")).toBe("false");
    });

    it("keeps focus on the open row across a re-render", () => {
      const item = { ...done("d-1", 100_000), status: "ok" as const, summary: "All green." };
      const { rerender } = render(<Disclosure items={[item]} now={NOW} />);

      const first = screen.getByRole("button", { expanded: false });
      // jsdom's click() skips the native focus-on-click, so emulate it.
      act(() => first.focus());
      fireEvent.click(first);
      expect(document.activeElement!.tagName).toBe("BUTTON");

      // A new running item lands before the done row, so its index changes.
      rerender(<Disclosure items={[running("d-2", 60_000), item]} now={NOW} />);

      const button = screen.getByRole("button", { expanded: true });
      expect(button.dataset.id).toBe("d-1");
      expect(document.activeElement).toBe(button);
    });

    it("keeps the same row node and its focus when a refresh renders the same items", () => {
      const items = [{ ...done("d-1", 100_000), status: "ok" as const, summary: "All green." }];
      const { rerender } = render(
        <DelegationRows items={items} now={NOW} open={new Set()} onToggle={() => {}} />,
      );
      const button = screen.getByRole("button", { expanded: false });
      act(() => button.focus());

      rerender(<DelegationRows items={items} now={NOW} open={new Set()} onToggle={() => {}} />);

      expect(screen.getByRole("button", { expanded: false })).toBe(button);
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

      const all = rows();
      expect(all).toHaveLength(3);
      for (const row of all) {
        expect(row.tagName).toBe("DIV");
        expect(row.classList.contains("yui-deleg__item--toggle")).toBe(false);
        expect(row.getElementsByClassName("yui-deleg__item-chev")).toHaveLength(0);
      }
    });
  });
});
