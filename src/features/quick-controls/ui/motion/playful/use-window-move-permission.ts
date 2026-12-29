/** macOS Accessibility permission for pushing other apps' windows: read on mount, focus and turn-on. */

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  WindowMovePermission,
  WindowMovePermissionState,
} from "../../../../../io/window/window-move-permission";

export function useWindowMovePermission(permission: WindowMovePermission): {
  state: WindowMovePermissionState | null;
  read(): Promise<WindowMovePermissionState | null>;
} {
  const [state, setState] = useState<WindowMovePermissionState | null>(null);
  // A read that began before a newer read or unmount is dropped.
  const latest = useRef(0);
  const mounted = useRef(true);

  const read = useCallback(async (): Promise<WindowMovePermissionState | null> => {
    const request = ++latest.current;
    const next = await permission.read();
    if (!mounted.current) return null;
    if (request === latest.current) setState(next);
    return next;
  }, [permission]);

  useEffect(() => {
    mounted.current = true;
    const onFocus = (): void => {
      void read();
    };
    void read();
    window.addEventListener("focus", onFocus);
    return () => {
      mounted.current = false;
      latest.current++;
      window.removeEventListener("focus", onFocus);
    };
  }, [read]);

  return { state, read };
}
