/** The signal chips on every transport, sharing the delegation chip's fold store. */
import type { SignalGroup } from "../../../contract";
import type { SignalRecord } from "../../../io/chat/conversation/signal-history-store";
import {
  createDelegationChipSettings,
  type DelegationChipSettingsStore,
  localStorageDelegationChipStorage,
} from "../../../settings/panels/delegation-chip-settings";
import { createSignalChips } from "../ui/signal-chips";
import { createSignalChipsModel } from "../ui/signal-chips-model";

/**
 * The signal chips beside the avatar — on every transport. Owns the fold store the delegation
 * chip shares, so a held press on either kind folds both.
 */
export function wireSignalChips(deps: {
  mount: HTMLElement;
  signalHistory: { records(): SignalRecord[]; subscribe(cb: () => void): () => void };
  /** Calls back when a line of hers begins, with the signal groups its turn ran with. */
  onLineBegin: (cb: (groups: readonly SignalGroup[]) => void) => () => void;
  register: (dispose: () => void) => void;
}): {
  onArrival: (group: SignalGroup) => void;
  onUpdate: (group: SignalGroup) => void;
  collapsed: DelegationChipSettingsStore;
} {
  const collapsed = createDelegationChipSettings({ storage: localStorageDelegationChipStorage() });
  const model = createSignalChipsModel({ history: deps.signalHistory });
  const chips = createSignalChips({ mount: deps.mount, model, collapsed });
  // Disposed in reverse: the chips unsubscribe before the stores they read go.
  deps.register(collapsed.dispose);
  deps.register(model.dispose);
  deps.register(chips.dispose);
  deps.register(deps.onLineBegin(model.lineBegan));
  return { onArrival: model.add, onUpdate: model.update, collapsed };
}
