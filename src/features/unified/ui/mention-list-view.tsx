/** The @ list as drawn: one option per matching character with its face, then @everyone. */

import { useSyncExternalStore } from "react";
import type { PresetEntry } from "../../../settings/preset/active-preset";
import { avatarEl } from "../../../ui/avatar/avatar";
import type { DrawStore } from "../../../ui/react-root/draw-store";
import { usePrepended } from "../../../ui/use-prepended/use-prepended";

export interface MentionOption {
  id: string;
  label: string;
  /** The character whose face leads the option; none for @everyone. */
  entry?: PresetEntry;
  sub?: string;
}

export interface MentionListDraw {
  options: MentionOption[];
}

interface CastOptionProps {
  id: string;
  entry: PresetEntry;
  label: string;
}

function CastOption({ id, entry, label }: CastOptionProps) {
  const { host } = usePrepended<HTMLDivElement>(() => avatarEl(entry, 14), [entry]);
  return (
    <div ref={host} className="yui-uc__opt" id={id}>
      <span className="yui-uc__opt-name">{label}</span>
    </div>
  );
}

interface MentionListViewProps {
  /** The list's id, which each option's id extends. */
  id: string;
  store: DrawStore<MentionListDraw>;
}

export function MentionListView({ id, store }: MentionListViewProps) {
  const { options } = useSyncExternalStore(store.subscribe, store.get);
  return options.map((option, i) =>
    option.entry ? (
      <CastOption key={option.id} id={`${id}-${i}`} entry={option.entry} label={option.label} />
    ) : (
      <div key={option.id} className="yui-uc__opt" id={`${id}-${i}`}>
        <span className="yui-uc__opt-name">{option.label}</span>
        {option.sub ? <span className="yui-uc__opt-sub">{option.sub}</span> : null}
      </div>
    ),
  );
}
