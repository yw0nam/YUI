/** The card's fields, send switch, reset, greeting list and file actions. */

import {
  type FormEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CARD_FIELD_MAX_LEN,
  type Card,
  type PersonaConfig,
} from "../../../../../config/validators/persona/types";
import { cardName } from "../../../../../io/chat/card/resolve-card";
import type { Logger } from "../../../../../logger";
import type { createAgentSettings } from "../../../../../settings/backend/agent-settings";
import { renameCharacter } from "../../../../../settings/preset/character-rename";
import type { PresetRegistry } from "../../../../../settings/preset/preset-registry";
import { Face } from "../../../../../ui/avatar/face";
import { Disclosure } from "../../../../../ui/controls/disclosure";
import { Row } from "../../../../../ui/controls/row/row";
import { Tip } from "../../../../../ui/controls/tooltip";
import { getLocale, LOCALE_DISPLAY_NAMES, t } from "../../../../../ui/i18n";
import { CARD_GUIDE_URL } from "../../constants";
import { SectionHead } from "../../sections/section-head/section-head";
import { setValue } from "../../sections/set-value/set-value";
import { WebSocketReason } from "../../sections/websocket-reason/websocket-reason";
import { StoreSwitchRow, type SwitchRowStore } from "../../switches/store-switch-row";
import { cardBase, currentCard, presetEntry } from "./card-entry";
import { CardFileRow } from "./card-file-row";
import type { CardIo, CardIoPorts } from "./card-io";
import "./card-section.css";
import { PLUS_GLYPH } from "../../glyphs";

type TextField =
  | "description"
  | "personality"
  | "scenario"
  | "first_mes"
  | "mes_example"
  | "system_prompt"
  | "post_history_instructions";

interface Stack {
  field: TextField;
  label: string;
  rows: number;
  sub?: string;
}

const STACKS: Stack[] = [
  { field: "description", label: "card.description", rows: 4 },
  { field: "personality", label: "card.personality", rows: 2 },
  { field: "scenario", label: "card.scenario", rows: 2 },
  { field: "first_mes", label: "card.greeting", rows: 2 },
];

const ADVANCED: Stack[] = [
  { field: "mes_example", label: "card.mes_example", rows: 4 },
  { field: "system_prompt", label: "card.system_prompt", rows: 4, sub: "card.system_prompt_sub" },
  { field: "post_history_instructions", label: "card.post_history", rows: 2 },
];

export function CardSection({
  agentSettings,
  registry,
  getPersona,
  isWebSocketMode,
  io,
  importBusy,
  vrmSelection,
  speakerSelection,
  inspectPresetVrm,
  log,
  refresh,
}: {
  agentSettings: ReturnType<typeof createAgentSettings>;
  /** Renames the preset; absent where the panel shows no preset header. */
  registry?: Pick<PresetRegistry, "rename">;
  /** The bundled config's default cards and fallback words; undefined until the config loads. */
  getPersona?: () => PersonaConfig | undefined;
  /** Whether WebSocket chat is the effective mode; on WebSocket only the file actions stay enabled. */
  isWebSocketMode: () => boolean;
  io: CardIo;
  /** Whether this window's card import runs, and its changes. */
  importBusy: CardIoPorts["importBusy"];
  vrmSelection: Parameters<typeof CardFileRow>[0]["vrmSelection"];
  speakerSelection: Parameters<typeof CardFileRow>[0]["speakerSelection"];
  inspectPresetVrm: CardIoPorts["inspectPresetVrm"];
  log: Logger;
  /** Repaints the section from the stores and the edit's own card. */
  refresh(): void;
}) {
  const nameRef = useRef<HTMLInputElement>(null);
  const fieldRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const greetRefs = useRef(new Map<number, HTMLTextAreaElement>());
  const [nameInvalid, setNameInvalid] = useState<boolean | undefined>(undefined);
  const nameInvalidRef = useRef(false);

  const a = agentSettings.current();
  const webSocket = isWebSocketMode();
  const own = a.card !== null;
  const card = a.card ?? cardBase(getPersona);
  const shown = presetEntry();
  const hasPicture = Boolean(shown.thumbnail);
  // The user's Send card switch folds the body; on WebSocket the greetings stay reachable.
  const open = webSocket || a.send_card;
  const help = t("card.help_aria");
  const sendCardStore = useMemo<SwitchRowStore>(
    () => ({
      get: () => ({ enabled: agentSettings.current().send_card }),
      setEnabled: (enabled) => agentSettings.setSendCard(enabled),
      subscribe: agentSettings.subscribe,
    }),
    [agentSettings],
  );

  useLayoutEffect(() => {
    const name = nameRef.current;
    if (name && !nameInvalidRef.current) setValue(name, cardName(card, shown));
    for (const [field, el] of Object.entries(fieldRefs.current))
      setValue(el, card[field as TextField]);
    for (const [i, el] of greetRefs.current) setValue(el, card.alternate_greetings[i] ?? "");
  });

  function base(): Card {
    return cardBase(getPersona);
  }

  function onInput(e: FormEvent<HTMLDivElement>): void {
    const el = e.target as HTMLInputElement | HTMLTextAreaElement;
    const field = el.dataset.cardField as TextField | "name" | undefined;
    if (field && field !== "name") {
      agentSettings.updateCard({ [field]: el.value }, base());
    } else if (el.dataset.greetingIndex !== undefined) {
      const next = [...currentCard(agentSettings, getPersona).alternate_greetings];
      next[Number(el.dataset.greetingIndex)] = el.value;
      agentSettings.updateCard({ alternate_greetings: next }, base());
    }
  }

  // The name is one value in two places: registry entry and card.name stay synced when rename succeeds;
  // blank on `default` restores the unnamed built-in entry and writes card.name = "".
  const commitName = useCallback(() => {
    const name = nameRef.current;
    if (!name) return;
    const entry = presetEntry();
    // Keep synchronous subscriber redraws from overwriting the typed invalid name in useLayoutEffect.
    nameInvalidRef.current = true;
    const ok = renameCharacter({
      entry,
      name: name.value,
      registry,
      allowBlankDefault: true,
      updateCardName: (next) => agentSettings.updateCard({ name: next }, cardBase(getPersona)),
    });
    nameInvalidRef.current = !ok;
    setNameInvalid(!ok);
    refresh();
  }, [agentSettings, registry, getPersona, refresh]);

  useEffect(() => {
    const name = nameRef.current;
    if (!name) return;
    name.addEventListener("change", commitName);
    return () => name.removeEventListener("change", commitName);
  }, [commitName]);

  function setGreetings(next: string[]): void {
    agentSettings.updateCard({ alternate_greetings: next }, base());
  }

  function addGreeting(): void {
    const next = [...currentCard(agentSettings, getPersona).alternate_greetings, ""];
    setGreetings(next);
    greetRefs.current.get(next.length - 1)?.focus();
  }

  function removeGreeting(index: number): void {
    setGreetings(
      currentCard(agentSettings, getPersona).alternate_greetings.filter((_, i) => i !== index),
    );
  }

  function resetCard(): void {
    nameInvalidRef.current = false;
    setNameInvalid(undefined);
    agentSettings.resetCard();
    log.info("card_reset");
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the fields and greetings share one input handler
    <div className="yui-sec yui-card" onInput={onInput} onBlur={refresh}>
      <SectionHead
        title={
          <>
            {t("card.label")}
            <Tip text={help}>
              <a
                className="yui-hint-dot yui-card__help"
                href={CARD_GUIDE_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={help}
              >
                ?
              </a>
            </Tip>
          </>
        }
      >
        <span className="yui-sec__state" hidden={!open || own}>
          {t("card.default_state", { language: LOCALE_DISPLAY_NAMES[getLocale()] })}
        </span>
        <button className="yui-reset" type="button" hidden={!open || !own} onClick={resetCard}>
          {t("card.reset")}
        </button>
      </SectionHead>
      <div className="yui-group yui-group--switch">
        <StoreSwitchRow
          className="yui-card-switch"
          labelKey="card.send_label"
          subKey="card.send_sub"
          ariaKey="card.send_label"
          disabled={webSocket}
          reason={<WebSocketReason reasonKey="websocket.reason_card" hidden={!webSocket} />}
          store={sendCardStore}
          logKey="card_send_toggle"
          log={log}
        />
      </div>
      <div className="yui-card-body" hidden={!open}>
        <div className="yui-group">
          <div className="yui-card__namerow">
            {hasPicture ? (
              <Face entry={shown} size={36} className="yui-card-thumb" />
            ) : (
              <span className="yui-card-thumb" hidden />
            )}
            <Row
              className={nameInvalid ? "yui-input-row is-invalid" : "yui-input-row"}
              htmlFor="yui-card-name"
              label={t("card.name")}
            >
              <div className="yui-input-wrap">
                <input
                  ref={nameRef}
                  className="yui-ep-input yui-card-name"
                  id="yui-card-name"
                  type="text"
                  aria-invalid={nameInvalid}
                  spellCheck={false}
                  autoComplete="off"
                  data-card-field="name"
                />
              </div>
            </Row>
          </div>
          {STACKS.map(({ field, label, rows, sub }) => (
            <div className="yui-stack" key={field}>
              <label className="yui-input-row__label" htmlFor={`yui-card-${field}`}>
                {t(label)}
              </label>
              <textarea
                ref={(el) => {
                  fieldRefs.current[field] = el;
                }}
                className="yui-textarea"
                id={`yui-card-${field}`}
                data-card-field={field}
                spellCheck={false}
                rows={rows}
                maxLength={CARD_FIELD_MAX_LEN}
                disabled={webSocket}
              />
              {sub && <p className="yui-row__sub">{t(sub)}</p>}
            </div>
          ))}
          {card.alternate_greetings.map((_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a row is its position in the list
            <div className="yui-stack yui-card-greeting" key={i}>
              <div className="yui-card__greet-head">
                <label className="yui-input-row__label" htmlFor={`yui-card-greeting-${i}`}>
                  {t("card.greeting_n", { n: i + 2 })}
                </label>
                <button
                  className="yui-link-btn yui-card-greeting__remove"
                  type="button"
                  data-index={i}
                  disabled={webSocket}
                  onClick={() => removeGreeting(i)}
                >
                  {t("card.greeting_remove")}
                </button>
              </div>
              <textarea
                ref={(el) => {
                  if (el) greetRefs.current.set(i, el);
                  else greetRefs.current.delete(i);
                }}
                className="yui-textarea"
                id={`yui-card-greeting-${i}`}
                data-greeting-index={i}
                spellCheck={false}
                rows={2}
                maxLength={CARD_FIELD_MAX_LEN}
                disabled={webSocket}
              />
            </div>
          ))}
          <div className="yui-row yui-row--action yui-card-add-row">
            <button
              className="yui-add-btn yui-card-add"
              type="button"
              disabled={webSocket}
              onClick={addGreeting}
            >
              {PLUS_GLYPH}
              {t("card.greeting_add")}
            </button>
          </div>
        </div>
        <Disclosure label={t("card.advanced")}>
          <div className="yui-group">
            {ADVANCED.map(({ field, label, rows, sub }) => (
              <div className="yui-stack" key={field}>
                <label className="yui-input-row__label" htmlFor={`yui-card-${field}`}>
                  {t(label)}
                </label>
                <textarea
                  ref={(el) => {
                    fieldRefs.current[field] = el;
                  }}
                  className="yui-textarea"
                  id={`yui-card-${field}`}
                  data-card-field={field}
                  spellCheck={false}
                  rows={rows}
                  maxLength={CARD_FIELD_MAX_LEN}
                  disabled={webSocket}
                />
                {sub && <p className="yui-row__sub">{t(sub)}</p>}
              </div>
            ))}
          </div>
        </Disclosure>
        <p className="yui-sec__foot">{t("card.macros")}</p>
      </div>
      <CardFileRow
        io={io}
        importBusy={importBusy}
        hasPicture={hasPicture}
        cardLabel={() => cardName(card, shown)}
        vrmSelection={vrmSelection}
        speakerSelection={speakerSelection}
        inspectPresetVrm={inspectPresetVrm}
        log={log}
      />
    </div>
  );
}
