/** Who the character is: description, personality and scenario behind one row, with the card's reset. */

import { substituteMacros } from "../../../../../io/chat/card/assemble-card";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../../ui/i18n";
import type { CardEdit } from "./card-edit";
import { CardField } from "./card-field";
import { CardLock } from "./card-lock";
import { CardReset } from "./card-reset";

const FIELDS = [
  { field: "description", label: "card.description", rows: 4 },
  { field: "personality", label: "card.personality", rows: 2 },
  { field: "scenario", label: "card.scenario", rows: 2 },
] as const;

interface PersonalityRowProps {
  edit: CardEdit;
  /** Whether the card goes to the agent at all. */
  sent: boolean;
  /** The names the card's macros stand for. */
  names: { charName: string; userName: string };
  onReset(): void;
}

/** The first line that says something, the personality's before the others. */
function firstLine({ personality, description, scenario }: CardEdit["card"]): string | undefined {
  return [personality, description, scenario]
    .flatMap((text) => text.split("\n"))
    .map((line) => line.trim())
    .find(Boolean);
}

export function PersonalityRow({ edit, sent, names, onReset }: PersonalityRowProps) {
  const { card, own, locked, update } = edit;
  const line = firstLine(card);
  const value = locked
    ? t("card.from_agent")
    : !sent
      ? t("card.not_sent")
      : line
        ? substituteMacros(line, { ...names, original: "" })
        : t("card.empty");
  return (
    <DisclosureRow className="yui-personality" label={t("card.personality")} value={value}>
      {locked ? <CardLock /> : null}
      {FIELDS.map(({ field, label, rows }) => (
        <CardField
          key={field}
          id={`yui-card-${field}`}
          field={field}
          label={t(label)}
          rows={rows}
          value={card[field]}
          disabled={locked}
          onEdit={(text) => update({ [field]: text })}
        />
      ))}
      <CardReset disabled={!own} onReset={onReset} />
    </DisclosureRow>
  );
}
