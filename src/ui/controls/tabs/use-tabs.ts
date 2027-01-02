/** Tab selection state and imperative handle shared with `TabsRoot`. */

import { type Ref, useImperativeHandle, useRef, useState } from "react";
import { flushSync } from "react-dom";

export interface TabsHandle {
  /** Selects a known tab and reports it, the selected one included; with options, focuses it. False for an unknown id. */
  select(id: string, focus?: FocusOptions): boolean;
  /** Focuses a tab without reporting it. */
  focus(id: string, opts?: FocusOptions): void;
  /** The selected tab's id. */
  selected(): string;
}

export interface TabsState {
  value: string;
  select(id: string): boolean;
}

const tabOf = (id: string): HTMLElement | null => document.getElementById(`yui-tab-${id}`);

export function useTabs(o: {
  ids: readonly string[];
  initial: string;
  /** Every selection, whatever drove it: a click, a key or the handle. */
  onSelect(id: string): void;
  handle: Ref<TabsHandle>;
}): TabsState {
  const [value, setValue] = useState(o.initial);
  const current = useRef(o.initial);

  const select = (id: string, focus?: FocusOptions): boolean => {
    if (!o.ids.includes(id)) return false;
    current.current = id;
    // Committed first, so the focus below lands on a selected tab and activateOnFocus stays quiet.
    flushSync(() => setValue(id));
    if (focus) tabOf(id)?.focus(focus);
    o.onSelect(id);
    return true;
  };

  useImperativeHandle(o.handle, () => ({
    select,
    focus: (id, opts) => tabOf(id)?.focus(opts),
    selected: () => current.current,
  }));

  return { value, select };
}
