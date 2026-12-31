// @vitest-environment jsdom
/** ConfirmRow — Cancel stands first and takes the focus with a plain focus() while the action is danger. */

import { cleanup, render } from "@testing-library/react";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmRow } from "./confirm-row";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("ConfirmRow", () => {
  afterEach(() => {
    act(() => cleanup());
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("focuses Cancel with a plain focus() when it shows", () => {
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    render(
      <ConfirmRow
        question="Delete it?"
        cancelLabel="Cancel"
        confirmLabel="Delete"
        onCancel={() => {}}
        onConfirm={() => {}}
      />,
    );

    expect(document.activeElement?.textContent).toBe("Cancel");
    expect(focus.mock.calls).toContainEqual([]);
  });
});
