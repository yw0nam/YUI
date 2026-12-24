/** Mouth tape: its switch row, dimmed while Playful reactions is off and still editable. */

import { clsx } from "clsx";
import type { Logger } from "../../../../logger";
import { StoreSwitchRow, type SwitchRowStore } from "../switches/store-switch-row";

export interface MouthTapeRowProps {
  store: SwitchRowStore;
  dimmed: boolean;
  log: Logger;
}

export function MouthTapeRow({ store, dimmed, log }: MouthTapeRowProps) {
  return (
    <div className={clsx("yui-mouth-tape-group", dimmed && "is-dim")}>
      <StoreSwitchRow
        className="yui-mouth-tape-switch"
        labelKey="mouthTape.label"
        ariaKey="mouthTape.label"
        store={store}
        logKey="mouth_tape_toggle"
        log={log}
      />
    </div>
  );
}
