/** Whether the activity record could open and window titles can be read: told by the record, and asked again when the window takes focus, as after System Settings. */

import { useEffect, useState } from "react";
import type { ActivityClient, ActivityStatus } from "../../../../../io/activity/activity-client";

export function useActivityStatus(
  activity: Pick<ActivityClient, "status" | "onStatus">,
  revision: number,
) {
  const [status, setStatus] = useState({ recordOpen: true, titlesReadable: true });

  // biome-ignore lint/correctness/useExhaustiveDependencies: the page open asks again.
  useEffect(() => {
    let active = true;
    const heard = ({ failed, titles_readable }: ActivityStatus): void => {
      if (active) setStatus({ recordOpen: !failed, titlesReadable: titles_readable });
    };
    const read = (): void => void activity.status().then(heard);
    const off = activity.onStatus(heard);
    window.addEventListener("focus", read);
    return () => {
      active = false;
      off();
      window.removeEventListener("focus", read);
    };
  }, [activity, revision]);

  return status;
}
