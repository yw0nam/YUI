/** The login item's state as the row shows it: read on mount and window focus, and after each set. */

import { useEffect, useRef, useState } from "react";
import type { LoginItem, LoginItemState } from "../io/login-item";

/** What the row shows: nothing before the first read, and a refused turn-on or turn-off until the next one. */
type LoginItemView = LoginItemState | "refused_on" | "refused_off" | null;

export function useLoginItem(loginItem: LoginItem): {
  view: LoginItemView;
  pending: boolean;
  set(on: boolean): Promise<void>;
} {
  const [view, setView] = useState<LoginItemView>(null);
  const [pending, setPending] = useState(false);
  // A read that began before the latest read or the latest set's answer is dropped.
  const latest = useRef(0);

  useEffect(() => {
    const read = async (): Promise<void> => {
      const request = ++latest.current;
      const state = await loginItem.read();
      if (request === latest.current) setView(state);
    };
    void read();
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [loginItem]);

  const set = async (on: boolean): Promise<void> => {
    setPending(true);
    const answer = await loginItem
      .set(on)
      .catch(() => (on ? ("refused_on" as const) : ("refused_off" as const)));
    latest.current++;
    setView(answer);
    setPending(false);
  };

  return { view, pending, set };
}
