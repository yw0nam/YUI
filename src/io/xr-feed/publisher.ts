/** Publishes viewer feed frames to the agent ingress through the viewer_feed_publish command. */
import type { Logger } from "../../logger";
import type { FeedFrame } from "./feed-frame";

export function createFeedPublisher(deps: {
  invoke: (cmd: string, args: Record<string, unknown>) => Promise<unknown>;
  log: Pick<Logger, "warn">;
}): (frame: FeedFrame) => void {
  let failedLogged = false;
  return (frame) => {
    void deps.invoke("viewer_feed_publish", { frame: JSON.stringify(frame) }).catch((error) => {
      if (failedLogged) return;
      failedLogged = true;
      deps.log.warn("viewer_feed_publish_failed", { error: String(error) });
    });
  };
}
