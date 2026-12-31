/** The one line under the server's fields: waiting, or what went wrong and what to check. */

import { t } from "../../../../../ui/i18n";
import { AgentError } from "../agent/agent-error";
import type { ServerOutcome } from "./use-server-connect";

interface ServerOutcomeLineProps {
  outcome: ServerOutcome;
  errorId?: string;
}

export function ServerOutcomeLine({ outcome, errorId }: ServerOutcomeLineProps) {
  switch (outcome.kind) {
    case "idle":
      return null;
    case "waiting":
      return (
        <p className="yui-check__checking" role="status">
          <i className="yui-check__dot" />
          {t("start.server_waiting", { host: outcome.host })}
        </p>
      );
    case "need_url":
      return <AgentError id={errorId} line={t("start.server_need_url")} />;
    case "bad_url":
      return <AgentError id={errorId} line={t("start.server_bad_url")} />;
    case "need_model":
      return (
        <AgentError
          id={errorId}
          line={t("start.server_no_list")}
          help={t("start.server_no_list_help")}
        />
      );
    case "refused":
      return (
        <AgentError
          id={errorId}
          line={t("start.server_refused")}
          help={t("start.server_refused_help")}
        />
      );
    case "no_answer":
      return (
        <AgentError
          id={errorId}
          line={t("start.server_no_answer", { host: outcome.host })}
          help={t("start.server_check_help")}
        />
      );
    case "error":
      return (
        <AgentError
          id={errorId}
          line={t("start.server_error", { host: outcome.host, status: outcome.status })}
          help={t("start.server_check_help")}
        />
      );
  }
}
