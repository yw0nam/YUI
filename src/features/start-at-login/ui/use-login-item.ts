/** The login item's state as the row shows it: read on mount and window focus, and after each set. */

import { useEffect, useRef, useState } from "react";
import type { LoginItem, LoginItemState } from "../io/login-item";

/** What the row shows: nothing before the first read, and `refused` until the read after a refused turn-on. */
type LoginItemView = LoginItemState | "refused" | null;

export function useLoginItem(loginItem: LoginItem): {
  view: LoginItemView;
  pending: boolean;
  set(on: boolean): Promise<void>;
} {
  const [view, setView] = useState<LoginItemView>(null);
  const [pending, setPending] = useState(false);
  // Only the latest request's answer is shown, so a slow read never covers a set.
  const latest = useRef(0);
  const setting = useRef(false);

  const read = async (): Promise<void> => {
    const request = ++latest.current;
    const state = await loginItem.read();
    if (request === latest.current) setView(state);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: read is new each render and reads only refs and loginItem.
  useEffect(() => {
    const onFocus = (): void => {
      if (!setting.current) void read();
    };
    onFocus();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [loginItem]);

  const set = async (on: boolean): Promise<void> => {
    latest.current++;
    setting.current = true;
    setPending(true);
    try {
      setView(await loginItem.set(on));
    } catch {
      // The refusal line speaks of adding YUI; after a refused turn-off the system still has it on.
      if (on) setView("refused");
      else await read();
    } finally {
      setting.current = false;
      setPending(false);
    }
  };

  return { view, pending, set };
}
