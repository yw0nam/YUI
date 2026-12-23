/** Whether window titles can be read: asked when the page opens and when the window takes focus, as after System Settings. */

import { useEffect, useState } from "react";
import type { ActivityClient } from "../../../../../io/activity/activity-client";

export function useTitlesReadable(activity: Pick<ActivityClient, "status">, revision: number) {
  const [readable, setReadable] = useState(true);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the page open asks again.
  useEffect(() => {
    let active = true;
    const read = async (): Promise<void> => {
      const { titles_readable } = await activity.status();
      if (active) setReadable(titles_readable);
    };
    void read();
    window.addEventListener("focus", read);
    return () => {
      active = false;
      window.removeEventListener("focus", read);
    };
  }, [activity, revision]);

  return readable;
}
