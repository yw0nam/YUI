// The release notice: shows the status label's neutral notice once when the backend names another release.

import type { PushSocket, PushSocketState } from "../../../io/chat/push/push-socket";
import { releaseGap } from "../../../io/chat/push/release-gap";
import type { TurnNoticeStore } from "../../../ui/chips/turn-notice";
import { t } from "../../../ui/i18n";

export function wireReleaseNotice(deps: {
  socket: Pick<PushSocket, "getState" | "onState">;
  appVersion: () => string;
  presetName: (baseUrl: string) => string | undefined;
  notice: Pick<TurnNoticeStore, "show">;
  openConnection: () => void;
}): () => void {
  let shown = false;
  const check = (state: PushSocketState): void => {
    if (shown || state.kind !== "ready") return;
    if (releaseGap(deps.appVersion(), state.backend_version) === null) return;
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
