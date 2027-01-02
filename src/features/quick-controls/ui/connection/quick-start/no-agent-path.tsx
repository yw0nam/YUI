/** No agent yet: a chat server's address and optional key, Connect with its one outcome line, then each agent's guide. */

import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { isWebSocketApi } from "../../../../../contract";
import { AGENT_PRESETS } from "../../../../../settings/backend/chat-provider-presets";
import { Button } from "../../../../../ui/controls/button/button";
import { t } from "../../../../../ui/i18n";
import { KeyLink } from "../../sections/key-entry/key-link";
import { ServerField } from "./server-field";
import { ServerOutcomeLine } from "./server-outcome-line";
import { type ServerConnectDeps, type ServerOutcome, useServerConnect } from "./use-server-connect";
import "../../../../../ui/controls/check-line/check-line.css";
import "./quick-start.css";

/** The address a local model server commonly serves on. */
const EXAMPLE_URL = "http://127.0.0.1:11434/v1";
const OUTCOME_ERROR_ID = "yui-start-error";

type OutcomeField = "url" | "key" | "model";

const OUTCOME_FIELD: Partial<Record<ServerOutcome["kind"], OutcomeField>> = {
  need_url: "url",
  bad_url: "url",
  refused: "key",
  need_model: "model",
};

export function NoAgentPath(deps: ServerConnectDeps) {
  // The server in use fills the form; an agent's address and key do not.
  const [initial] = useState(() => {
    const chat = deps.connection.read();
    return isWebSocketApi(chat.api) ? { url: "", key: "" } : { url: chat.url, key: chat.key };
  });
  const [url, setUrl] = useState(initial.url);
  const [key, setKey] = useState(initial.key);
  const [model, setModel] = useState("");
  // The address answered without a model list, so the form asks for the name.
  const [asksModel, setAsksModel] = useState(false);
  const { outcome, connect, clearOutcome } = useServerConnect(deps);
  const urlRef = useRef<HTMLInputElement>(null);
  const keyRef = useRef<HTMLInputElement>(null);
  const modelRef = useRef<HTMLInputElement>(null);
  const connectRef = useRef<HTMLButtonElement>(null);
  const waiting = outcome.kind === "waiting";
  const errorField = OUTCOME_FIELD[outcome.kind];

  if (outcome.kind === "need_model" && !asksModel) setAsksModel(true);

  // Focus goes to what fixes the outcome.
  useLayoutEffect(() => {
    const fieldRefs: Record<OutcomeField, RefObject<HTMLInputElement | null>> = {
      url: urlRef,
      key: keyRef,
      model: modelRef,
    };
    const target = errorField
      ? fieldRefs[errorField]
      : outcome.kind === "no_answer" || outcome.kind === "error"
        ? connectRef
        : null;
    target?.current?.focus();
  }, [outcome, errorField]);

  return (
    <form
      className="yui-start__form yui-start__rise"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void connect({ url, key, model: asksModel ? model : "" });
      }}
    >
      <ServerField
        id="yui-start-url"
        labelKey="start.server_url"
        placeholder={EXAMPLE_URL}
        value={url}
        onChange={(next) => {
          setUrl(next);
          setAsksModel(false);
          clearOutcome();
        }}
        disabled={waiting}
        errorId={errorField === "url" ? OUTCOME_ERROR_ID : undefined}
        ref={urlRef}
      />
      <ServerField
        id="yui-start-key"
        labelKey="start.server_key"
        placeholder={t("start.server_key_placeholder")}
        value={key}
        onChange={(next) => {
          setKey(next);
          if (errorField === "key") clearOutcome();
        }}
        secret
        disabled={waiting}
        errorId={errorField === "key" ? OUTCOME_ERROR_ID : undefined}
        ref={keyRef}
      />
      {asksModel ? (
        <ServerField
          id="yui-start-model"
          labelKey="start.server_model"
          value={model}
          onChange={(next) => {
            setModel(next);
            if (errorField === "model") clearOutcome();
          }}
          disabled={waiting}
          errorId={errorField === "model" ? OUTCOME_ERROR_ID : undefined}
          ref={modelRef}
        />
      ) : null}
      <div className="yui-start__foot">
        <ServerOutcomeLine outcome={outcome} errorId={OUTCOME_ERROR_ID} />
        <Button ref={connectRef} variant="primary" size="sm" type="submit" disabled={waiting}>
          {t("start.connect")}
        </Button>
        <span className="yui-start__guides">
          {AGENT_PRESETS.map((agent) => (
            <KeyLink
              key={agent.id}
              url={agent.agent.installUrl}
              labelKey="start.install_guide"
              vars={{ name: agent.name }}
            />
          ))}
        </span>
      </div>
    </form>
  );
}
