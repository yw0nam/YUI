/** How the character feels toward the user, on one row; open, a slider per target sets her relation by hand. */

import { useSyncExternalStore } from "react";
import type { PersonaConfig } from "../../../../../config/validators/persona/types";
import type { PresetEntry } from "../../../../../settings/preset/active-preset";
import { attitudeOf, type Relations } from "../../../../../settings/relations/relations-store";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../../ui/i18n";
import { presetDisplayName } from "../../../../../ui/preset-display-name";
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

export function FeelingRow({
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
  const value = !on
    ? t("head.off")
    : own.user
      ? t(`relation.attitude.${attitudeOf(own.user.value)}`)
      : t("relations.not_rated");
  return (
    <DisclosureRow className="yui-relations" label={t("relations.feeling")} value={value}>
      {on ? (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset would restyle the rows
        <div className="yui-relations__rows" role="group" aria-label={t("relations.feeling")}>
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
      ) : (
        <p className="yui-relations__off">{t("relations.off_line")}</p>
      )}
    </DisclosureRow>
  );
}
