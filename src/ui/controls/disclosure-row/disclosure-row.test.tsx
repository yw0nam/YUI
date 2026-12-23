// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DisclosureRow } from "./disclosure-row";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(cleanup);

describe("DisclosureRow", () => {
  it("shows its name and value closed, and opens its fields on a click of the row", () => {
    const { container } = render(
      <DisclosureRow label="Voice" value="Default voice">
        <p>fields</p>
      </DisclosureRow>,
    );
    const details = container.querySelector("details");
    const summary = container.querySelector("summary");
    expect([details?.open, summary?.textContent]).toEqual([false, "Voice Default voice"]);

    fireEvent.click(summary!);

    expect(details?.open).toBe(true);
    expect(details?.querySelector("p")?.textContent).toBe("fields");
    expect(container.querySelector("[role=switch]")).toBeNull();
  });

  it("holds the whole value in its title", () => {
    const { container } = render(
      <DisclosureRow label="Personality" value="Quiet at first, then talks about the sea">
        <p>fields</p>
      </DisclosureRow>,
    );
    expect(container.querySelector("[title]")?.getAttribute("title")).toBe(
      "Quiet at first, then talks about the sea",
    );
  });

  it("turns a switch named after the row, outside the summary, and stays closed", () => {
    const onCheckedChange = vi.fn();
    const { container } = render(
      <DisclosureRow label="Greetings" value="09:00" switch={{ checked: false, onCheckedChange }}>
        <p>fields</p>
      </DisclosureRow>,
    );
    const control = container.querySelector("[role=switch]");
    expect([control?.getAttribute("aria-label"), control?.closest("summary")]).toEqual([
      "Greetings",
      null,
    ]);

    fireEvent.click(control!);

    expect(onCheckedChange.mock.calls).toEqual([[true]]);
    expect(container.querySelector("details")?.open).toBe(false);
  });
});
