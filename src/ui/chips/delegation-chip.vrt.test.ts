// The delegation chip on the plate's row, measured with the real stylesheets in WebKit.
import { expect, it } from "vitest";
import "../../styles.css";
import "../message/message-window.css";
import { createDelegationsStore } from "../../io/bridge/delegations/delegations-store";
import { createDelegationChipSettings } from "../../settings/panels/delegation-chip-settings";
import { setLocale } from "../i18n";
import { createDelegationChip } from "./delegation-chip";

it("beside the plate a lost connection shows its dot alone, and the chip keeps the words as its name", () => {
  setLocale("en");
  document.body.innerHTML =
    '<div class="yui-ui yui-ui--message"><div class="yui-plate-row"></div></div>';
  const chip = createDelegationChip({
    mount: document.querySelector<HTMLElement>(".yui-plate-row")!,
    store: createDelegationsStore(),
    collapsed: createDelegationChipSettings(),
    webSocketState: { getState: () => ({ kind: "connecting" }), onState: () => () => {} },
    onOpenSettings() {},
  });
  const button = chip.el.querySelector(".yui-deleg__chip")!;

  expect({
    words: chip.el.querySelector(".yui-deleg__label")!.getClientRects().length,
    dot: chip.el.querySelector(".yui-deleg__dot")!.getClientRects().length,
    name: button.getAttribute("aria-label"),
  }).toEqual({ words: 0, dot: 1, name: "Connecting…" });
  chip.dispose();
});
