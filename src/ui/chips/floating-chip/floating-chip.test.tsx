// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { FloatingChip } from "./floating-chip";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  act(() => cleanup());
  document.body.innerHTML = "";
});

it("is a button named by its label, with no count unless one is given", () => {
  const onClick = vi.fn();
  const { queryByRole } = render(<FloatingChip label="Briefing" onClick={onClick} />);
  const button = queryByRole("button", { name: "Briefing" });
  expect(button?.textContent).toBe("Briefing");

  fireEvent.click(button!);
  expect(onClick).toHaveBeenCalledTimes(1);
});

it("draws its icon, label and count in order, and leaves the count out of its name", () => {
  const { container, queryByRole } = render(
    <FloatingChip className="yui-threadchip" icon={<i>*</i>} label="Waiting" count={2} />,
  );
  const button = container.querySelector("button")!;
  expect([...button.children].map((part) => part.textContent)).toEqual(["*", "Waiting", "2"]);
  expect(button.classList.contains("yui-floating-chip")).toBe(true);
  expect(button.classList.contains("yui-threadchip")).toBe(true);
  expect(queryByRole("button", { name: /2/ })).toBe(null);
});
