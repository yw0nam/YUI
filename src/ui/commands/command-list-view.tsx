/** The command list as drawn: the shown groups with their rows, then the footer's counts and usage. */

import { useSyncExternalStore } from "react";
import type { DrawStore } from "../react-root/draw-store";

/** One row: a Skill command's argument hint, or a Backend command's `args`, as its hint. */
export interface CommandRow {
  name: string;
  description: string;
  hint: string;
}

export interface CommandListDraw {
  groups: { label: string; rows: CommandRow[] }[];
  /** The listbox's label; unset until a list first opens. */
  label?: string;
  count: string;
  usage: string;
}

interface CommandListViewProps {
  /** The rows element's id, which each row's id extends. */
  id: string;
  store: DrawStore<CommandListDraw>;
}

export function CommandListView({ id, store }: CommandListViewProps) {
  const { groups, label, count, usage } = useSyncExternalStore(store.subscribe, store.get);
  let index = 0;
  return (
    <>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: createListbox gives this element its listbox role */}
      <div className="yui-cmd-list__rows" id={id} aria-label={label}>
        {groups
          .filter((group) => group.rows.length > 0)
          .map((group) => (
            // biome-ignore lint/a11y/useSemanticElements: a listbox's option group, which a fieldset cannot be
            <div key={group.label} role="group" aria-label={group.label}>
              <div className="yui-cmd-list__group" aria-hidden="true">
                {group.label}
              </div>
              {group.rows.map((row) => {
                const i = index++;
                return (
                  <div key={i} className="yui-cmd-list__row" id={`${id}-${i}`}>
                    <span>
                      {`/${row.name}`}
                      {row.hint ? <span className="yui-cmd-list__hint">{row.hint}</span> : null}
                    </span>
                    <span className="yui-cmd-list__description">{row.description}</span>
                  </div>
                );
              })}
            </div>
          ))}
      </div>
      <div className="yui-cmd-list__footer">
        <span>{count}</span>
        <span>{usage}</span>
      </div>
    </>
  );
}
