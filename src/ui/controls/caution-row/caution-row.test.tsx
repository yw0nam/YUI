// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { CautionRow } from "./caution-row";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(cleanup);

it("tells the fact in its title while closed, and shows the details on a click", () => {
  const { container } = render(
    <CautionRow label="Window titles go to Google">
      <p>The time, the app and the title.</p>
    </CautionRow>,
  );
  const details = container.querySelector("details");
  const summary = container.querySelector("summary");
  expect([details?.open, summary?.textContent]).toEqual([false, "Window titles go to Google"]);
  expect(summary?.querySelector("[data-icon=warn]")?.getAttribute("aria-hidden")).toBe("true");

  fireEvent.click(summary!);

  expect(details?.open).toBe(true);
  expect(details?.querySelector("p")?.textContent).toBe("The time, the app and the title.");
});
