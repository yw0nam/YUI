/** Deletes the last hour or everything from the activity record; rejects when not everything was deleted. */

import type { Logger } from "../../logger";
import type { ActivityClient } from "./activity-client";

const HOUR_MS = 3_600_000;

export type ForgetSpan = "hour" | "all";

export async function forget(
  span: ForgetSpan,
  activity: Pick<ActivityClient, "deleteSince" | "deleteAll">,
  log: Pick<Logger, "warn">,
): Promise<void> {
  try {
    await (span === "hour" ? activity.deleteSince(Date.now() - HOUR_MS) : activity.deleteAll());
  } catch (err) {
    // The error may name a file; the span alone is logged.
    log.warn("delete_incomplete", { span });
    throw err;
  }
}
