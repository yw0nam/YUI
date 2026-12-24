// @vitest-environment jsdom
// The chain cap row shows the bundled default until the user sets a cap.

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { createGuardrailsSettings } from "../../../../../settings/backend/guardrails-settings";
import { setLocale } from "../../../../../ui/i18n";
import { ChainCapRow } from "./chain-cap-row";

afterEach(cleanup);

it("shows a bundled default that loads after the first render", () => {
  setLocale("en");
  const store = createGuardrailsSettings();
  const { rerender } = render(<ChainCapRow store={store} />);
  const input = screen.getByRole<HTMLInputElement>("textbox");
  expect(input.value).toBe("");

  rerender(
    <ChainCapRow
      store={store}
      defaults={{ tier2_max: 24, urgent_max: 120, addressed_chain_max: 2 }}
    />,
  );

  expect(input.value).toBe("2");
});
