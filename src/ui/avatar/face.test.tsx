// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { act } from "react";
import { afterEach, expect, it } from "vitest";
import { Face } from "./face";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  act(() => cleanup());
  document.body.innerHTML = "";
});

it("redraws the face when only the portrait changes", () => {
  const { container, rerender } = render(
    <Face entry={{ id: "p", name: "P", portrait: "asset://head.png?v=1" }} size={20} />,
  );
  expect(container.querySelector("img")?.getAttribute("src")).toBe("asset://head.png?v=1");

  rerender(<Face entry={{ id: "p", name: "P", portrait: "asset://head.png?v=2" }} size={20} />);

  expect(container.querySelector("img")?.getAttribute("src")).toBe("asset://head.png?v=2");
});
