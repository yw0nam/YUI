/** Example dialogue and the two instruction texts, behind one row that names the filled ones. */

import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../../ui/i18n";
import type { CardEdit } from "./card-edit";
import { CardField } from "./card-field";
import { CardLock } from "./card-lock";

const FIELDS = [
  { field: "mes_example", label: "card.mes_example", rows: 4, sub: undefined },
  { field: "system_prompt", label: "card.system_prompt", rows: 4, sub: "card.system_prompt_sub" },
  { field: "post_history_instructions", label: "card.post_history", rows: 2, sub: undefined },
] as const;

interface ExamplesRowProps {
  edit: CardEdit;
}

export function ExamplesRow({ edit }: ExamplesRowProps) {
  const { card, locked, update } = edit;
  const filled = FIELDS.filter(({ field }) => card[field].trim()).map(({ label }) => t(label));
  const value = locked ? t("card.not_used") : filled.join(", ") || t("card.empty");
  return (
    <DisclosureRow className="yui-examples" label={t("card.examples")} value={value}>
      {locked ? <CardLock /> : null}
      {FIELDS.map(({ field, label, rows, sub }) => (
        <CardField
          key={field}
          id={`yui-card-${field}`}
          field={field}
          label={t(label)}
          rows={rows}
          sub={sub && t(sub)}
          value={card[field]}
          disabled={locked}
          onEdit={(text) => update({ [field]: text })}
        />
      ))}
    </DisclosureRow>
  );
}
