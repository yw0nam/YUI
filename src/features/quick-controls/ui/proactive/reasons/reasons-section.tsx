/** Why she speaks up: the edited character's reasons as rows that open in place, then her quiet switch. */

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  MAX_SPEAKING_REASONS,
  type SpeakingReasonsSettingsStore,
} from "../../../../../settings/noticing/speaking-reasons-settings";
import { t } from "../../../../../ui/i18n";
import { useNotify } from "../../../../../ui/use-snapshot/use-notify";
import { useSnapshot } from "../../../../../ui/use-snapshot/use-snapshot";
import { PLUS_GLYPH } from "../../glyphs";
import { SectionHead } from "../../sections/section-head/section-head";
import { SwitchRow } from "../../switches/switch-row";
import type { NoticingDeps } from "../noticing/noticing-section";
import { ReasonRow } from "./reason-row";

interface RestNoteProps {
  settings: NoticingDeps["settings"];
  onTurnOn(): void;
  onCheckKey(): void;
}

/** The line under the title: how to change a reason, or why they rest now and the way out. */
function RestNote({ settings, onTurnOn, onCheckKey }: RestNoteProps) {
  useNotify(settings.subscribe);
  const { enabled, paused, accepted, provider } = settings.get();
  const rest = !enabled
    ? { why: "off", go: "speaking_reasons.turn_on", onGo: onTurnOn }
    : paused
      ? { why: "paused", go: "noticing.resume", onGo: () => settings.setPaused(false) }
      : !accepted[provider]
        ? { why: "unchecked", go: "speaking_reasons.check_key", onGo: onCheckKey }
        : null;
  if (!rest) return t("speaking_reasons.note");
  return (
    <>
      {t(`speaking_reasons.${rest.why}`)}{" "}
      <button type="button" className="yui-link-btn yui-page-link" onClick={rest.onGo}>
        {t(rest.go)}
      </button>
    </>
  );
}

interface ReasonsSectionProps extends RestNoteProps {
  store: SpeakingReasonsSettingsStore;
  /** The edited character's name, for the scope note. */
  characterName: string;
}

export function ReasonsSection({ store, characterName, ...rest }: ReasonsSectionProps) {
  const { quiet, entries } = useSnapshot(store.get, store.subscribe);
  const [openId, setOpenId] = useState<string | null>(null);
  const [added, setAdded] = useState<readonly string[]>([]);
  const list = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const full = entries.length >= MAX_SPEAKING_REASONS;

  function add(): void {
    const reason = store.addReason();
    if (!reason) return;
    setAdded((ids) => [...ids, reason.id]);
    setOpenId(reason.id);
  }

  function remove(id: string, index: number): void {
    flushSync(() => store.removeReason(id));
    const rows = list.current?.querySelectorAll<HTMLButtonElement>(".yui-cue__label");
    (rows?.[Math.min(index, rows.length - 1)] ?? addButton.current)?.focus();
  }

  return (
    <div className="yui-sec yui-reasons">
      <SectionHead title={t("speaking_reasons.title")} note={<RestNote {...rest} />}>
        <span className="yui-sec__scope">{t("scope.only", { name: characterName })}</span>
      </SectionHead>
      <div className="yui-group">
        <div className="yui-cue-list" ref={list}>
          {entries.map((reason, index) => (
            <ReasonRow
              key={reason.id}
              reason={reason}
              open={openId === reason.id}
              fresh={added.includes(reason.id)}
              store={store}
              onToggle={() => setOpenId(openId === reason.id ? null : reason.id)}
              onRemove={() => remove(reason.id, index)}
            />
          ))}
        </div>
        <div className="yui-row yui-row--action">
          <button
            ref={addButton}
            type="button"
            className="yui-add-btn"
            disabled={full}
            onClick={add}
          >
            {PLUS_GLYPH}
            {t("speaking_reasons.add")}
          </button>
          {full ? (
            <p className="yui-reason__line" role="status">
              {t("speaking_reasons.limit_rows", { n: MAX_SPEAKING_REASONS })}
            </p>
          ) : null}
        </div>
      </div>
      <div className="yui-group">
        <SwitchRow
          label={t("speaks_when_quiet.label")}
          ariaLabel={t("speaks_when_quiet.label")}
          sub={t("speaks_when_quiet.sub")}
          checked={quiet}
          onCheckedChange={store.setQuiet}
        />
      </div>
      <p className="yui-sec__foot">{t("speaking_reasons.foot")}</p>
    </div>
  );
}
