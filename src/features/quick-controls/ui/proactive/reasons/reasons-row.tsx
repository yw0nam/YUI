/** Why the edited character speaks up: one folded row over her reasons, each opened in place, and the way to add one. */

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  MAX_SPEAKING_REASONS,
  type SpeakingReasonsSettingsStore,
} from "../../../../../settings/noticing/speaking-reasons-settings";
import { Button } from "../../../../../ui/controls/button/button";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../../ui/i18n";
import { useSnapshot } from "../../../../../ui/use-snapshot/use-snapshot";
import { PLUS_GLYPH } from "../../glyphs";
import { useTabScope } from "../../tabs/tab-scope";
import { ReasonRow } from "./reason-row";
import "./reasons-row.css";

interface ReasonsRowProps {
  store: SpeakingReasonsSettingsStore;
  /** Why the reasons rest now, with the way out where there is one; null while they work. */
  rest: { why: "off" | "paused" | "unavailable"; go?: string; onGo?: () => void } | null;
}

export function ReasonsRow({ store, rest }: ReasonsRowProps) {
  const { entries } = useSnapshot(store.get, store.subscribe);
  const name = useTabScope().name ?? t("character.unnamed");
  const [added, setAdded] = useState<readonly string[]>([]);
  const list = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const full = entries.length >= MAX_SPEAKING_REASONS;

  function add(): void {
    const reason = store.addReason();
    if (reason) setAdded((ids) => [...ids, reason.id]);
  }

  function remove(id: string, index: number): void {
    flushSync(() => store.removeReason(id));
    const rows = list.current?.querySelectorAll<HTMLElement>("summary");
    (rows?.[Math.min(index, rows.length - 1)] ?? addButton.current)?.focus();
  }

  return (
    <DisclosureRow
      className="yui-reasons"
      label={t("speaking_reasons.title", { name })}
      value={t("speaking_reasons.count", { n: entries.filter((r) => r.enabled).length })}
    >
      {rest ? (
        <p className="yui-noticing__note">
          {t(`speaking_reasons.${rest.why}`)}{" "}
          {rest.go ? (
            <Button variant="link" onClick={rest.onGo}>
              {t(rest.go)}
            </Button>
          ) : null}
        </p>
      ) : null}
      <div className="yui-reasons__list" ref={list}>
        {entries.map((reason, index) => (
          <ReasonRow
            key={reason.id}
            reason={reason}
            characterName={name}
            fresh={added.includes(reason.id)}
            store={store}
            onRemove={() => remove(reason.id, index)}
          />
        ))}
      </div>
      <div className="yui-row yui-row--action">
        <Button ref={addButton} size="sm" disabled={full} onClick={add}>
          {PLUS_GLYPH}
          {t("speaking_reasons.add")}
        </Button>
        {full ? (
          <p className="yui-reason__line" role="status">
            {t("speaking_reasons.limit_rows", { n: MAX_SPEAKING_REASONS })}
          </p>
        ) : null}
      </div>
    </DisclosureRow>
  );
}
