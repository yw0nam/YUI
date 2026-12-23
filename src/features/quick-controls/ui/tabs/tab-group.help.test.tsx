// @vitest-environment jsdom
// A group's help is a "?" beside its heading that shows its text on a press.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { setLocale } from "../../../../ui/i18n";
import { TabGroup } from "./tab-group";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(cleanup);

it("shows a group's help on a press of the button named after the group", () => {
  setLocale("en");
  render(
    <TabGroup scope="all" title="When she speaks" help="She waits while you type.">
      <p>row</p>
    </TabGroup>,
  );
  expect(screen.queryByText("She waits while you type.")).toBeNull();
  const help = screen.queryByRole("button", { name: "About When she speaks" });
  expect(help).not.toBeNull();
  if (help) fireEvent.click(help);
  expect(screen.getByText("She waits while you type.").textContent).toBe(
    "She waits while you type.",
  );
});
