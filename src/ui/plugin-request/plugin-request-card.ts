/** Renders a Plugin request in the Ask window, its title and time left in the head it is given: what an agent wants to run, a field per secret, Deny and Allow, then the host's work after Allow; its owner decides when it closes. */

import "../settings-request/settings-request-card.css";
import "./plugin-request-card.css";
import { oneLine } from "../../io/chat/one-line";
import type {
  PluginRequestDecision,
  PluginRequestFrame,
} from "../../io/chat/tools/plugins/plugin-request-frame";
import type { CardHead } from "../ask/card-head";
import { countdown } from "../ask/countdown";
import { t } from "../i18n";
import { markClipped } from "../scroll-fade/scroll-fade";
import { make } from "../settings-request/settings-request-card";
import { CHECK_SVG } from "../threads/glyphs";
import { renderFacts } from "./plugin-facts";

// The risk line's terminal and each key label's key, inline at 15px and 13px.
const RISK_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M7 9l3 2-3 2M12 13h4"/></svg>';
const KEY_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.7 12.3 20 3M16 7l3 3"/></svg>';

export interface PluginRequestCard {
  /** Draws this request, or hides on undefined; the same request_id and phase keep the DOM, the typed values and focus. */
  set(frame: PluginRequestFrame | undefined): void;
  onDecision(cb: (decision: PluginRequestDecision) => boolean): void;
  /** The failed card's close link, with its request_id. */
  onDismiss(cb: (id: string) => void): void;
  dispose(): void;
}

export function createPluginRequestCard(deps: {
  mount: HTMLElement;
  head: CardHead;
}): PluginRequestCard {
  const handlers: Array<(decision: PluginRequestDecision) => boolean> = [];
  const dismissHandlers: Array<(id: string) => void> = [];
  let shown: string | undefined;
  let fields: HTMLInputElement[] = [];
  let stopCountdown = (): void => {};
  const { title, time } = deps.head;
  title.classList.add("yui-settings-card__title");
  // Re-measures the scroll boxes' edge fades; a render, a scroll and each tick of the deadline call it, so a slot resize is caught.
  let fade = (): void => {};

  const el = make("section", "yui-ask-card yui-settings-card yui-plugin-card");
  el.hidden = true;
  deps.mount.append(el);

  // Typed values live only in the fields; they are wiped before the fields leave the DOM.
  function clear(): void {
    for (const field of fields) field.value = "";
    fields = [];
  }

  /** The card past its answer: one line under its title for the host's work, its result, the turn's stop or its expiry, or its failure. */
  function renderPhase(frame: PluginRequestFrame): void {
    el.classList.add("is-phase");
    if (frame.phase === "failed") {
      el.replaceChildren(failure(frame));
      return;
    }
    const line = make("p", `yui-plugin-card__result is-${frame.phase}`);
    line.setAttribute("role", "status");
    if (frame.phase === "busy") {
      line.append(
        make("span", "yui-plugin-card__spin"),
        t(`plugin_request.busy_${frame.kind}`, { id: frame.plugin.id }),
      );
    } else if (frame.phase === "stopped") {
      line.textContent = t(`plugin_request.stopped_${frame.kind}`);
    } else if (frame.phase === "done" || frame.phase === "expired") {
      line.textContent = t(`plugin_request.${frame.phase}_${frame.kind}`, { id: frame.plugin.id });
      if (frame.phase === "done") line.insertAdjacentHTML("afterbegin", CHECK_SVG);
    }
    el.replaceChildren(line);
  }

  /** The failure's headline over the host's raw reason, with links that copy it and that close the card. */
  function failure(frame: PluginRequestFrame): HTMLElement {
    const part = make("div", "yui-plugin-card__failure");
    const headline = make("p", "yui-plugin-card__failed-title", t("plugin_request.failed_title"));
    const reason = make("pre", "yui-plugin-card__failed", frame.reason ?? "");
    reason.setAttribute("role", "alert");
    const links = make("div", "yui-plugin-card__links");
    const copy = make("button", "yui-settings-card__link", t("plugin_request.copy_error"));
    const close = make("button", "yui-settings-card__link", t("plugin_request.dismiss"));
    copy.type = close.type = "button";
    copy.addEventListener("click", () => {
      const shown = (key: string) => () => {
        copy.textContent = t(key);
      };
      Promise.resolve()
        .then(() => navigator.clipboard.writeText(frame.reason ?? ""))
        .then(shown("plugin_request.copied"), shown("plugin_request.copy_failed"));
    });
    close.addEventListener("click", () => {
      for (const cb of dismissHandlers) cb(frame.request_id);
    });
    links.append(copy, close);
    part.append(headline, reason, links);
    return part;
  }

  function render(frame: PluginRequestFrame): void {
    el.classList.remove("is-phase");

    const fixed = make("div", "yui-plugin-card__fixed");
    if (frame.kind !== "remove") {
      const risk = make("p", "yui-plugin-card__risk");
      risk.insertAdjacentHTML("afterbegin", RISK_SVG);
      risk.append(make("span", "", t("plugin_request.risk")));
      fixed.append(risk);
      // The key fields and their help share one tinted box.
      const keys = make("div", "yui-plugin-card__keys");
      for (const secret of frame.plugin.secrets) {
        const label = make("label", "yui-plugin-card__secret");
        const key = make("span", "yui-plugin-card__key");
        key.insertAdjacentHTML("afterbegin", KEY_SVG);
        key.append(secret.name);
        if (secret.saved) key.append(make("em", "", t("plugin_request.saved")));
        const field = make("input", "yui-settings-card__field yui-plugin-card__field");
        field.type = "password";
        field.autocomplete = "off";
        field.spellcheck = false;
        field.name = secret.name;
        field.placeholder = t(
          secret.saved ? "plugin_request.saved_placeholder" : "plugin_request.secret_placeholder",
        );
        field.required = !secret.saved;
        label.append(key, field);
        keys.append(label);
        fields.push(field);
      }
      if (fields.length) {
        keys.append(
          make(
            "p",
            "yui-plugin-card__help",
            t("plugin_request.secret_help", { name: oneLine(frame.name) }),
          ),
        );
        fixed.append(keys);
      }
    }

    const body = make("div", "yui-settings-card__body yui-plugin-card__body");
    fade = () => {
      markClipped(fixed, { top: true });
      markClipped(body, { top: true });
    };
    renderFacts(body, frame, fade);
    for (const part of [fixed, body]) part.addEventListener("scroll", fade);

    const actions = make("div", "yui-settings-card__actions");
    const need = make("span", "yui-plugin-card__need");
    const deny = make("button", "yui-settings-card__button", t("settings_request.deny"));
    const allow = make(
      "button",
      "yui-settings-card__button yui-settings-card__allow",
      t("settings_request.allow"),
    );
    deny.type = allow.type = "button";
    actions.append(need, deny, allow);

    // Allow waits for every unsaved secret, and the line beside it names the first one still empty.
    function gate(): void {
      const missing = fields.find((field) => field.required && field.value === "");
      allow.disabled = missing !== undefined;
      need.hidden = missing === undefined;
      need.textContent = missing ? t("plugin_request.need", { key: missing.name }) : "";
    }
    function emit(allowed: boolean): void {
      const decision: PluginRequestDecision = {
        type: "plugin_request",
        request_id: frame.request_id,
        allow: allowed,
      };
      if (allowed) {
        decision.secrets = Object.fromEntries(
          fields.filter((field) => field.value !== "").map((field) => [field.name, field.value]),
        );
      }
      for (const cb of handlers) cb(decision);
    }
    for (const field of fields) field.addEventListener("input", gate);
    deny.addEventListener("click", () => emit(false));
    allow.addEventListener("click", () => emit(true));
    gate();

    el.setAttribute("aria-label", t("plugin_request.label"));
    el.replaceChildren(...(fixed.childElementCount ? [fixed] : []), body, actions);
    fade();
    if (frame.kind === "remove") deny.focus({ preventScroll: true });
  }

  return {
    set(frame) {
      stopCountdown();
      el.hidden = !frame;
      const key = frame && `${frame.request_id}:${frame.phase ?? ""}`;
      if (key !== shown) {
        clear();
        title.textContent = frame
          ? t(`plugin_request.title_${frame.kind}`, { name: oneLine(frame.name) })
          : "";
        if (!frame) el.replaceChildren();
        else if (frame.phase) renderPhase(frame);
        else render(frame);
      }
      shown = key;
      if (!frame || frame.phase) {
        time.hidden = true;
        return;
      }
      stopCountdown = countdown(time, frame.expires_at, fade);
    },
    onDecision(cb) {
      handlers.push(cb);
    },
    onDismiss(cb) {
      dismissHandlers.push(cb);
    },
    dispose() {
      stopCountdown();
      clear();
      el.remove();
    },
  };
}
