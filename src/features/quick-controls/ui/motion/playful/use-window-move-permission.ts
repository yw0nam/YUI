/** macOS Accessibility permission for pushing other apps' windows: read on mount, focus and turn-on. */

import { useEffect, useRef, useState } from "react";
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

  const read = async (): Promise<WindowMovePermissionState | null> => {
    const request = ++latest.current;
    const next = await permission.read();
    if (!mounted.current) return null;
    if (request === latest.current) setState(next);
    return next;
  };

  useEffect(() => {
    mounted.current = true;
    const refresh = (): void => {
      const request = ++latest.current;
      void permission.read().then((next) => {
        if (mounted.current && request === latest.current) setState(next);
      });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      mounted.current = false;
      latest.current++;
      window.removeEventListener("focus", refresh);
    };
  }, [permission]);

  return { state, read };
}
