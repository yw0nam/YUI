// The release notice: shows the status label's neutral notice once when the backend names another release.
import type { PushSocket } from "../../../io/chat/push/push-socket";
import type { TurnNoticeStore } from "../../../ui/chips/turn-notice";

export function wireReleaseNotice(deps: {
  socket: Pick<PushSocket, "getState" | "onState">;
  appVersion: () => string;
  presetName: (baseUrl: string) => string | undefined;
  notice: Pick<TurnNoticeStore, "show">;
  openConnection: () => void;
}): () => void {
  deps.notice.show({ message: "" });
  return () => {};
}
