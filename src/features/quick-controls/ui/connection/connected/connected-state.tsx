/**
 * The connected state: the done line right after a connect (or the free key's rejected line), the
 * row naming the connection with Change, and its live status line.
 */

import type { PushSocketState } from "../../../../../io/chat/push/push-socket";
import type { createProactiveSettings } from "../../../../../settings/cues/proactive-settings";
import type { createScheduleSettings } from "../../../../../settings/cues/schedule-settings";
import { t } from "../../../../../ui/i18n";
import { DONE_GLYPH, WARN_GLYPH } from "../../glyphs";
import { hostOf } from "../../sections/server-line/host";
import { pushStatusView, StatusLine } from "../../sections/status-line/status-line";
import { FreeConversationsRow } from "../quick-start/free-conversations-row";
import { GeminiRows } from "../quick-start/gemini-rows";
import type { QuickStart } from "../quick-start/quick-start";
import type { ChatReading } from "../setup/chat-reading";

export function ConnectedState({
  chat,
  done,
  quick,
  pushState,
  reconnectPush,
  onChange,
  proactiveSettings,
  scheduleSettings,
}: {
  chat: ChatReading;
  /** The done line's text key, right after a connect; null hides it. */
  done: string | null;
  quick: QuickStart;
  pushState: PushSocketState | undefined;
  reconnectPush: () => void;
  /** Change on a connection other than the free key's. */
  onChange: () => void;
  proactiveSettings: Pick<
    ReturnType<typeof createProactiveSettings>,
    "get" | "setEnabled" | "subscribe"
  >;
  scheduleSettings: Pick<
    ReturnType<typeof createScheduleSettings>,
    "get" | "setEnabled" | "subscribe"
  >;
}) {
  const free = chat.server === "free";
  const push = chat.api === "push";
  const host = hostOf(chat.url);
  const sub =
    push || chat.model === "" ? host : t("start.agent_filled", { model: chat.model, host });
  // On push the socket's state; elsewhere no line here.
  const status = push && pushState !== undefined ? pushStatusView(pushState) : null;
  const rejected = free && quick.view.rejected;
  return (
    <div className="yui-start__key-stack">
      {rejected ? (
        <p className="yui-start__rejected yui-check__fade" role="alert">
          {WARN_GLYPH}
          <span>{t("start.key_rejected")}</span>
        </p>
      ) : done ? (
        <p className="yui-start__done yui-check__fade" role="status">
          {DONE_GLYPH}
          <span>{t(done)}</span>
        </p>
      ) : null}
      {free && done === "start.done" && !rejected ? (
        <div className="yui-group">
          <FreeConversationsRow
            proactiveSettings={proactiveSettings}
            scheduleSettings={scheduleSettings}
          />
        </div>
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
        {status && !done ? <StatusLine view={status} onAction={reconnectPush} /> : null}
      </div>
    </div>
  );
}
