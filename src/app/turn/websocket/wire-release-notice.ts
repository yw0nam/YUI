// The release notice: shows the status label's neutral notice once when the backend names another release, and takes it down when a later ready names the app's.

import { releaseGap } from "../../../io/chat/websocket/release-gap";
import type {
  WebSocketClient,
  WebSocketClientState,
} from "../../../io/chat/websocket/websocket-client";
import type { TurnNoticeStore } from "../../../ui/chips/turn-notice";
import { t } from "../../../ui/i18n";

export function wireReleaseNotice(deps: {
  socket: Pick<WebSocketClient, "getState" | "onState">;
  appVersion: () => string;
  presetName: (baseUrl: string) => string | undefined;
  notice: Pick<TurnNoticeStore, "show" | "clear">;
  openConnection: () => void;
}): () => void {
  let shown = false;
  const check = (state: WebSocketClientState): void => {
    if (state.kind !== "ready") return;
    if (releaseGap(deps.appVersion(), state.backend_version) === null) {
      if (shown) deps.notice.clear();
      return;
    }
    if (shown) return;
    shown = true;
    const name = deps.presetName(state.base_url);
    deps.notice.show({
      message: name === undefined ? t("release.notice_host") : t("release.notice", { name }),
      action: { label: t("release.notice_action"), onClick: deps.openConnection },
    });
  };
  check(deps.socket.getState());
  return deps.socket.onState(check);
}
