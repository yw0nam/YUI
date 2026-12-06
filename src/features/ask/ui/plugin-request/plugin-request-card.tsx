/** A Plugin request's card in the Ask window: what an agent wants to run, a field per secret, Deny and Allow, then the host's work after Allow; its owner decides when it closes. */

import "../settings-request/settings-request-card.css";
import "./plugin-request-card.css";
import clsx from "clsx";
import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { oneLine } from "../../../../io/chat/one-line";
import type {
  PluginRequestDecision,
  PluginRequestFrame,
  PluginRequestPlugin,
} from "../../../../io/chat/tools/run/plugin-request-frame";
import { copyText } from "../../../../ui/copy-text/copy-text";
import { useSecondsLeft } from "../../../../ui/countdown/use-seconds-left";
import { Glyph } from "../../../../ui/glyph/glyph";
import { CHECK_PATHS, GLYPH_ATTRS } from "../../../../ui/glyph/glyph-markup";
import { t } from "../../../../ui/i18n";
import { useScrollFade } from "../../../../ui/scroll-fade/use-scroll-fade";
import { PluginFacts } from "./plugin-facts";

// The risk line's terminal and each key label's key, inline at 15px and 13px.
const RISK_SVG = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="3" y="4" width="18" height="13" rx="2" />
    <path d="M8 21h8M7 9l3 2-3 2M12 13h4" />
  </svg>
);
const KEY_SVG = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <circle cx="7.5" cy="15.5" r="4.5" />
    <path d="M10.7 12.3 20 3M16 7l3 3" />
  </svg>
);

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

/** The failure's headline over the host's raw reason, with links that copy it and that close the card. */
function Failure({ frame, onDismiss }: { frame: PluginRequestFrame; onDismiss(id: string): void }) {
  const [copy, setCopy] = useState("ask_window.copy_error");
  return (
    <div className="yui-plugin-card__failure">
      <p className="yui-plugin-card__failed-title">{t("plugin_request.failed_title")}</p>
      <pre className="yui-plugin-card__failed" role="alert">
        {frame.reason ?? ""}
      </pre>
      <div className="yui-plugin-card__links">
        <button
          type="button"
          className="yui-settings-card__link"
          onClick={async () => {
            const copied = await copyText(frame.reason ?? "");
            setCopy(copied ? "ask_window.copied" : "ask_window.copy_failed");
          }}
        >
          {t(copy)}
        </button>
        <button
          type="button"
          className="yui-settings-card__link"
          onClick={() => onDismiss(frame.request_id)}
        >
          {t("ask_window.close")}
        </button>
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
        {KEY_SVG}
        {secret.name}
        {secret.saved && <em>{t("plugin_request.saved")}</em>}
      </span>
      <input
        ref={el}
        className="yui-settings-card__field yui-plugin-card__field"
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

/** The request waiting for its answer: the risk line, a field per secret, the facts, Deny and Allow. */
function PluginForm({
  frame,
  onDecision,
}: {
  frame: PluginRequestFrame;
  onDecision(decision: PluginRequestDecision): void;
}) {
  const { secrets } = frame.plugin;
  const fields = useRef(new Map<string, HTMLInputElement>());
  const [filled, setFilled] = useState<ReadonlySet<string>>(new Set());
  const fixed = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const deny = useRef<HTMLButtonElement>(null);
  const fixedFade = useScrollFade("yui-plugin-card__fixed", { top: true });
  const bodyFade = useScrollFade("yui-settings-card__body yui-plugin-card__body", { top: true });

  // Re-measures the scroll boxes' edge fades; a render, a scroll, the files fold and each tick of the deadline call it.
  const fade = (): void => {
    if (fixed.current) fixedFade.measure(fixed.current);
    if (body.current) bodyFade.measure(body.current);
  };
  useSecondsLeft(frame.expires_at);
  useLayoutEffect(fade);
  const onScroll = () => flushSync(fade);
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
      {frame.kind !== "remove" && (
        <div ref={fixed} className={fixedFade.className} onScroll={onScroll}>
          <p className="yui-plugin-card__risk">
            {RISK_SVG}
            <span>{t("plugin_request.risk")}</span>
          </p>
          {secrets.length > 0 && (
            // The key fields and their help share one tinted box.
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
        </div>
      )}
      <div ref={body} className={bodyFade.className} onScroll={onScroll}>
        <PluginFacts frame={frame} onToggle={fade} />
      </div>
      <div className="yui-settings-card__actions">
        <span className="yui-plugin-card__need" hidden={missing === undefined}>
          {missing ? t("plugin_request.need", { key: missing.name }) : ""}
        </span>
        <button
          ref={deny}
          type="button"
          className="yui-settings-card__button"
          onClick={() => emit(false)}
        >
          {t("settings_request.deny")}
        </button>
        <button
          type="button"
          className="yui-settings-card__button yui-settings-card__allow"
          disabled={missing !== undefined}
          onClick={() => emit(true)}
        >
          {t("settings_request.allow")}
        </button>
      </div>
    </>
  );
}
