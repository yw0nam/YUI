// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button } from "./button";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("Button", () => {
  afterEach(() => {
    act(() => cleanup());
    document.body.innerHTML = "";
  });

  it("is a soft, medium native button that does not submit", () => {
    const onClick = vi.fn();
    const button = render(<Button onClick={onClick}>Reconnect</Button>).getByRole("button", {
      name: "Reconnect",
    });
    expect(button.tagName).toBe("BUTTON");
    expect(button.getAttribute("type")).toBe("button");
    expect(button.dataset.variant).toBe("soft");
    expect(button.dataset.size).toBe("md");

    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("carries its variant, size and the caller's type and layout class", () => {
    const button = render(
      <Button variant="danger" size="sm" type="submit" className="yui-cue__confirm">
        Delete
      </Button>,
    ).getByRole("button", { name: "Delete" });
    expect(button.dataset.variant).toBe("danger");
    expect(button.dataset.size).toBe("sm");
    expect(button.getAttribute("type")).toBe("submit");
    expect(button.classList.contains("yui-btn")).toBe(true);
    expect(button.classList.contains("yui-cue__confirm")).toBe(true);
  });

  it("names an icon-only button by its label, which the type requires", () => {
    const { getByRole } = render(
      <Button variant="quiet" iconOnly aria-label="Close">
        <svg aria-hidden="true" />
      </Button>,
    );
    expect(getByRole("button", { name: "Close" }).hasAttribute("data-icon-only")).toBe(true);

    // @ts-expect-error an icon-only button without a label has no name
    const unnamed = <Button iconOnly />;
    expect(unnamed.props.iconOnly).toBe(true);
  });

  it("ignores a click while disabled", () => {
    const onClick = vi.fn();
    const button = render(
      <Button disabled onClick={onClick}>
        Send
      </Button>,
    ).getByRole("button", { name: "Send" });
    fireEvent.click(button);
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(onClick).not.toHaveBeenCalled();
  });
});
