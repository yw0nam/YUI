// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { setLocale } from "../../../ui/i18n";
import { SignalDetails } from "./signal-details-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("SignalDetails", () => {
  afterEach(() => {
    act(() => cleanup());
    setLocale("en");
  });

  it.each([
    ["en", "03:51 PM"],
    ["ko", "오후 03:51"],
  ] as const)("shows the received time in the app locale %s", (locale, expected) => {
    setLocale(locale);
    const { container } = render(
      <SignalDetails
        item={{
          group: {
            envelope: {
              source: "gh",
              event_type: "ci.failed",
              delivery: "batched",
              event_id: "e1",
              occurred_at: 1,
            },
            items: [],
          },
          delivery: "batched",
          received_at: new Date(2026, 0, 2, 15, 51).getTime(),
        }}
        onDismiss={() => {}}
        onClose={() => {}}
      />,
    );

    const received = container.querySelector(".yui-sigdetails__rows dd:last-of-type")!.textContent!;
    expect(received.replace(/\s/g, " ")).toBe(expected);
  });

  it.each([
    ["a label", "build 214", ["Kind", "Received"]],
    ["no label", undefined, ["Received"]],
  ] as const)("with %s names what the source line leaves out, and folds the raw items", (_name, label, terms) => {
    const { container, queryByRole } = render(
      <SignalDetails
        item={{
          group: {
            envelope: {
              source: "gh",
              event_type: "ci.failed",
              label,
              delivery: "batched",
              event_id: "e1",
              occurred_at: 1,
            },
            items: [{ run: 214 }],
          },
          delivery: "batched",
          received_at: 0,
        }}
        onDismiss={() => {}}
        onClose={() => {}}
      />,
    );

    expect([...container.querySelectorAll("dt")].map((dt) => dt.textContent)).toEqual(terms);
    const fold = container.querySelector("details");
    expect([fold?.open, fold?.querySelector("summary")?.textContent]).toEqual([false, "Raw data"]);
    expect(fold?.querySelector("pre")?.textContent).toContain('"run": 214');
    expect(queryByRole("button", { name: "Close" })?.dataset.variant).toBe("quiet");
  });
});
