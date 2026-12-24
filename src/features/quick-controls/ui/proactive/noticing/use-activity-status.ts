/** Whether the activity record opened and window titles can be read: asked when the page opens, when remembering turns on, and when the window takes focus, as after System Settings. */

import { useEffect, useRef, useState } from "react";
import type { ActivityClient } from "../../../../../io/activity/activity-client";

/** The pet window opens the record after the switch turns. */
const OPENING_MS = 1_500;

export function useActivityStatus(
  activity: Pick<ActivityClient, "status">,
  running: boolean,
  revision: number,
) {
  const [status, setStatus] = useState({ recordOpen: true, titlesReadable: true });
  const wasRunning = useRef(running);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the page open asks again.
  useEffect(() => {
    let active = true;
    const read = async (): Promise<void> => {
      const { on, titles_readable } = await activity.status();
      if (active) setStatus({ recordOpen: on || !running, titlesReadable: titles_readable });
    };
    const turnedOn = running && !wasRunning.current;
    wasRunning.current = running;
    const timer = setTimeout(read, turnedOn ? OPENING_MS : 0);
    window.addEventListener("focus", read);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener("focus", read);
    };
  }, [activity, running, revision]);

  return status;
}
