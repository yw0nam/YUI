// @vitest-environment jsdom
/** rename-input.test.tsx — the inline rename field: refused commit stays open, optional error renders as alert. */

import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RenameInput } from "./rename-input";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(cleanup);

describe("RenameInput", () => {
  it("after a refused Enter, an edited name commits on the next Enter", () => {
    const onCommit = vi.fn((name: string) => name !== "taken");
    const { container } = render(
      <RenameInput
        label="taken"
        classPrefix="yui-vrm"
        namespace="vrm"
        onCommit={onCommit}
        onCancel={vi.fn()}
      />,
    );
    const input = container.querySelector<HTMLInputElement>(".yui-ep-input")!;

    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.change(input, { target: { value: "free" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onCommit.mock.calls.map(([name]) => name)).toEqual(["taken", "free"]);
  });

  it("renders an optional hint and error alert when provided", () => {
    const { container, getByRole } = render(
      <RenameInput
        label="wave"
        classPrefix="yui-motions"
        namespace="motions"
        showTick={false}
        hint="She picks it by this name in conversation."
        error="Name is taken."
        onCommit={() => false}
        onCancel={vi.fn()}
      />,
    );

    expect(container.querySelector(".yui-motions__tick")).toBeNull();
    expect(container.querySelector(".yui-motions__rename-note")?.textContent).toBe(
      "She picks it by this name in conversation.",
    );
    expect(getByRole("alert").textContent).toBe("Name is taken.");
  });
});
