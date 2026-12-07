/** The Body page's Relations section: one row per target with a slider that sets this preset's relation by hand, shown while the Relations switch is on. */

import { useSyncExternalStore } from "react";
import type { PersonaConfig } from "../../../../../config/validators/persona/types";
import type { PresetEntry } from "../../../../../settings/preset/active-preset";
import type { Relations } from "../../../../../settings/relations/relations-store";
import { t } from "../../../../../ui/i18n";
import { presetDisplayName } from "../../../../../ui/preset-display-name";
import { SectionHead } from "../../sections/section-head/section-head";
import "./relations-edit.css";
import { RelationRow } from "./relation-row";
import type { RelationsPort } from "./relations-port";

/** "you" for `user`, else the character's display name, else the id. */
function targetName(id: string, presets: readonly PresetEntry[], persona?: PersonaConfig): string {
  if (id === "user") return t("relation.to_you");
  const entry = presets.find((p) => p.id === id);
  return entry ? presetDisplayName(entry, { persona }) : id;
}

/** The rated targets: "you" first, then by value, close first; ties keep registry order. */
function ratedInOrder(targets: readonly string[], own: Relations): string[] {
  return targets
    .filter((id) => own[id])
    .sort((a, b) => (a === "user" ? -1 : b === "user" ? 1 : own[b]!.value - own[a]!.value));
}

export function RelationsEditSection({
  store,
  enabled,
  self,
  presets,
  getPersona,
  preview,
  log,
}: RelationsPort) {
  const own = useSyncExternalStore(store.subscribe, store.current);
  const on = useSyncExternalStore(enabled.subscribe, enabled.current);
  // The presets are read on each render and not subscribed: a rename shows on the next open or write.
  const list = presets();
  const persona = getPersona?.();
  const nameOf = (id: string): string => targetName(id, list, persona);
  const targets = ["user", ...list.map((p) => p.id).filter((id) => id !== self)];
  const rated = ratedInOrder(targets, own);
  const ordered = [...rated, ...targets.filter((id) => !own[id])];
  return (
    <div className="yui-sec yui-relations">
      <SectionHead title={t("relations.section")} />
      <p className="yui-sec__note yui-relations__note" hidden={!on}>
        {t("relations.note", { name: nameOf(self) })}
      </p>
      <p className="yui-sec__note yui-relations__off" hidden={on}>
        {t("relations.off_note")}
      </p>
      {/* biome-ignore lint/a11y/useSemanticElements: the row group the panel's shared row CSS styles */}
      <div
        className="yui-group yui-relations__rows"
        role="group"
        aria-label={t("relations.section")}
        hidden={!on}
      >
        {ordered.map((target, i) => (
          <RelationRow
            key={target}
            target={target}
            name={nameOf(target)}
            selfName={nameOf(self)}
            record={own[target]}
            firstUnrated={i === rated.length}
            store={store}
            preview={preview}
            log={log}
          />
        ))}
      </div>
    </div>
  );
}
