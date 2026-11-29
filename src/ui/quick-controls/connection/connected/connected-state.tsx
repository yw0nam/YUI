/**
 * The connected state: the done line right after a connect (or the free key's rejected line), the
 * row naming the connection with Change, and its live status line.
 */

import type { PushSocketState } from "../../../../io/chat/push/push-socket";
import { t } from "../../../i18n";
import { DONE_GLYPH, WARN_GLYPH } from "../../glyphs";
import { hostOf } from "../../sections/server-line/host";
import { pushStatusView, StatusLine } from "../chat/chat-status";
import { GeminiRows } from "../quick-start/gemini-rows";
import type { QuickStart } from "../quick-start/quick-start";
import type { ChatReading } from "../setup/chat-reading";
import type { useTokenStatus } from "./token-status";

export function ConnectedState({
  chat,
  done,
  quick,
  pushState,
  reconnectPush,
  tokenStatus,
  onChange,
}: {
  chat: ChatReading;
  /** The done line's text key, right after a connect; null hides it. */
  done: string | null;
  quick: QuickStart;
  pushState: PushSocketState | undefined;
  reconnectPush: () => void;
  tokenStatus: ReturnType<typeof useTokenStatus>;
  /** Change on a connection other than the free key's. */
  onChange: () => void;
}) {
  const free = chat.server === "free";
  const push = chat.api === "push";
  const host = hostOf(chat.url);
  const sub =
    push || chat.model === "" ? host : t("start.agent_filled", { model: chat.model, host });
  // On push the socket's state; on a token agent its probe; elsewhere no line here.
  const status = push
    ? pushState === undefined
      ? null
      : pushStatusView(pushState)
    : chat.preset?.agent
      ? tokenStatus.view
      : null;
  const rejected = free && quick.view.rejected;
  return (
    <div className="yui-start__key-stack">
      {rejected ? (
        <p className="yui-start__rejected yui-start__fade" role="alert">
          {WARN_GLYPH}
          <span>{t("start.key_rejected")}</span>
        </p>
      ) : done ? (
        <p className="yui-start__done yui-start__fade" role="status">
          {DONE_GLYPH}
          <span className="yui-start__done-text">{t(done)}</span>
        </p>
      ) : null}
      <div className="yui-group yui-start__connected">
        {free ? (
          <GeminiRows quick={quick} />
        ) : (
          <div className="yui-row">
            <div className="yui-row__main">
              <span className="yui-row__label">{chat.preset?.name ?? host}</span>
              <span className="yui-row__sub">{sub}</span>
            </div>
            <button className="yui-link-btn yui-help-btn" type="button" onClick={onChange}>
              {t("start.agent_change")}
            </button>
          </div>
        )}
        {/* Right after a connect the done line says it. */}
        {status && !done ? (
          <StatusLine
            view={status}
            onAction={() => (push ? reconnectPush() : tokenStatus.run(chat.url, chat.key))}
          />
        ) : null}
      </div>
    </div>
  );
}
