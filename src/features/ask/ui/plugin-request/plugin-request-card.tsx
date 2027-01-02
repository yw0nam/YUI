/** A Plugin request's card in the Ask window: what an agent wants to run, a field per secret, Deny and Allow, then the host's work after Allow; its owner decides when it closes. */

import "../settings-request/settings-request-card.css";
import "./plugin-request-card.css";
import clsx from "clsx";
import { useLayoutEffect, useRef, useState } from "react";
import { oneLine } from "../../../../io/chat/one-line";
import type {
  PluginRequestDecision,
  PluginRequestFrame,
  PluginRequestPlugin,
} from "../../../../io/chat/tools/run/plugin-request-frame";
import { Button } from "../../../../ui/controls/button/button";
import { copyText } from "../../../../ui/copy-text/copy-text";
import { Glyph } from "../../../../ui/glyph/glyph";
import { CHECK_PATHS, GLYPH_ATTRS } from "../../../../ui/glyph/glyph-markup";
import { Icon } from "../../../../ui/glyph/icon/icon";
import { t } from "../../../../ui/i18n";
import { PluginCause } from "../../../../ui/notices/plugin-cause";
import { RiskLine } from "../card/risk-line";
import { whyLine } from "../settings-request/change-lines";
import { FoldToggle } from "./fold-toggle";
import { PluginFacts } from "./plugin-facts";

/** The request's title for the Ask window's head. */
export const pluginRequestTitle = (frame: PluginRequestFrame): string =>
  t(`plugin_request.title_${frame.kind}`, { name: oneLine(frame.name) });

interface PluginRequestCardProps {
  frame: PluginRequestFrame;
  onDecision(decision: PluginRequestDecision): void;
  /** The failed card's close link, with its request_id. */
  onDismiss(id: string): void;
}

export function PluginRequestCard({ frame, onDecision, onDismiss }: PluginRequestCardProps) {
  return (
    <section
      className={clsx("yui-ask-card yui-settings-card yui-plugin-card", frame.phase && "is-phase")}
      aria-label={t("plugin_request.label")}
    >
      {frame.phase === "failed" ? (
        <Failure frame={frame} onDismiss={onDismiss} />
      ) : frame.phase ? (
        <PhaseLine key={frame.phase} frame={frame} />
      ) : (
        <PluginForm frame={frame} onDecision={onDecision} />
      )}
    </section>
  );
}

/** The card past its answer: one line for the host's work, its result, the turn's stop or its expiry; each phase draws a new line, so its fade plays. */
function PhaseLine({ frame }: { frame: PluginRequestFrame }) {
  const { phase, kind } = frame;
  const id = frame.plugin.id;
  return (
    <p className={clsx("yui-plugin-card__result", phase && `is-${phase}`)} role="status">
      {phase === "busy" && (
        <>
          <span className="yui-plugin-card__spin" />
          {t(`plugin_request.busy_${kind}`, { id })}
        </>
      )}
      {phase === "stopped" && t(`plugin_request.stopped_${kind}`)}
      {phase === "done" && <Glyph attrs={GLYPH_ATTRS} paths={CHECK_PATHS} />}
      {(phase === "done" || phase === "expired") && t(`plugin_request.${phase}_${kind}`, { id })}
    </p>
  );
}

/** A known failure shows its translated sentence with Details; an unknown one shows the title over the host's first line. */
function Failure({ frame, onDismiss }: { frame: PluginRequestFrame; onDismiss(id: string): void }) {
  const [copy, setCopy] = useState("ask_window.copy_error");
  const [open, setOpen] = useState(false);
  const [first, ...rest] = (frame.reason ?? "").trim().split("\n");
  return (
    <div
      className={clsx("yui-plugin-card__failure", frame.code && "yui-plugin-card__failure--cause")}
    >
      {frame.code ? (
        <PluginCause code={frame.code} place="ask" detail={frame.reason ?? ""} />
      ) : (
        <>
          <p className="yui-plugin-card__failed-title">{t("plugin_request.failed_title")}</p>
          <pre className="yui-plugin-card__failed" role="alert">
            {first}
          </pre>
          {rest.length > 0 && (
            <FoldToggle
              label={t("plugin_request.failed_more")}
              open={open}
              onToggle={() => setOpen(!open)}
            />
          )}
          {open && <pre className="yui-plugin-card__failed">{rest.join("\n")}</pre>}
        </>
      )}
      <div className="yui-plugin-card__links">
        <Button
          variant="link"
          onClick={async () => {
            const copied = await copyText(frame.reason ?? "");
            setCopy(copied ? "ask_window.copied" : "ask_window.copy_failed");
          }}
        >
          {t(copy)}
        </Button>
        <Button variant="link" onClick={() => onDismiss(frame.request_id)}>
          {t("ask_window.close")}
        </Button>
      </div>
    </div>
  );
}

/** One secret's labelled field; its typed value lives only in the field and is wiped as the field leaves. */
function SecretField({
  secret,
  fields,
  onFilled,
}: {
  secret: PluginRequestPlugin["secrets"][number];
  /** The card's fields by secret name, which Allow reads. */
  fields: Map<string, HTMLInputElement>;
  onFilled(has: boolean): void;
}) {
  const el = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const input = el.current!;
    fields.set(secret.name, input);
    return () => {
      input.value = "";
      fields.delete(secret.name);
    };
  }, [fields, secret.name]);
  return (
    <label className="yui-plugin-card__secret">
      <span className="yui-plugin-card__key">
        <Icon name="key" size={18} />
        {secret.name}
        {secret.saved && <em>{t("plugin_request.saved")}</em>}
      </span>
      <input
        ref={el}
        className="yui-settings-card__field"
        type="password"
        autoComplete="off"
        spellCheck={false}
        name={secret.name}
        placeholder={t(
          secret.saved ? "plugin_request.saved_placeholder" : "plugin_request.secret_placeholder",
        )}
        required={!secret.saved}
        onInput={(e) => onFilled(e.currentTarget.value !== "")}
      />
    </label>
  );
}

/** The request waiting for its answer: the risk line, the facts, a field per secret, Deny and Allow. */
function PluginForm({
  frame,
  onDecision,
}: {
  frame: PluginRequestFrame;
  onDecision(decision: PluginRequestDecision): void;
}) {
  const { secrets } = frame.plugin;
  const why = whyLine(frame.why);
  const fields = useRef(new Map<string, HTMLInputElement>());
  const [filled, setFilled] = useState<ReadonlySet<string>>(new Set());
  const deny = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (frame.kind === "remove") deny.current?.focus({ preventScroll: true });
  }, [frame.kind]);

  // Allow waits for every unsaved secret, and the line beside it names the first one still empty.
  const missing = secrets.find((secret) => !secret.saved && !filled.has(secret.name));

  function emit(allowed: boolean): void {
    const decision: PluginRequestDecision = {
      type: "plugin_request",
      request_id: frame.request_id,
      allow: allowed,
    };
    if (allowed) {
      decision.secrets = Object.fromEntries(
        [...fields.current]
          .filter(([, field]) => field.value !== "")
          .map(([name, field]) => [name, field.value]),
      );
    }
    onDecision(decision);
  }

  return (
    <>
      {frame.kind !== "remove" && <RiskLine text={t("plugin_request.risk")} />}
      <PluginFacts frame={frame} />
      {why && <p className="yui-settings-card__why">{why}</p>}
      {frame.kind !== "remove" && secrets.length > 0 && (
        <div className="yui-plugin-card__keys">
          {secrets.map((secret) => (
            <SecretField
              key={secret.name}
              secret={secret}
              fields={fields.current}
              onFilled={(has) =>
                setFilled((now) => {
                  const next = new Set(now);
                  if (has) next.add(secret.name);
                  else next.delete(secret.name);
                  return next;
                })
              }
            />
          ))}
          <p className="yui-plugin-card__help">
            {t("plugin_request.secret_help", { name: oneLine(frame.name) })}
          </p>
        </div>
      )}
      <div className="yui-ask-card__actions">
        {missing && (
          <p className="yui-ask-card__note">{t("plugin_request.need", { key: missing.name })}</p>
        )}
        <Button ref={deny} onClick={() => emit(false)}>
          {t("settings_request.deny")}
        </Button>
        <Button variant="outline" disabled={missing !== undefined} onClick={() => emit(true)}>
          {t("settings_request.allow")}
        </Button>
      </div>
    </>
  );
}
