/** The greetings: the card's first message and its alternates behind one row that counts them. */

import { useRef } from "react";
import { flushSync } from "react-dom";
import { Button } from "../../../../../ui/controls/button/button";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../../ui/i18n";
import { PLUS_GLYPH } from "../../glyphs";
import type { CardEdit } from "./card-edit";
import { CardField } from "./card-field";
import { CardLock } from "./card-lock";

interface GreetingsRowProps {
  edit: CardEdit;
}

export function GreetingsRow({ edit }: GreetingsRowProps) {
  const { card, locked, update } = edit;
  const alternates = card.alternate_greetings;
  const count = [card.first_mes, ...alternates].filter((text) => text.trim()).length;
  const list = useRef<HTMLDivElement>(null);
  const value = locked
    ? t("card.not_used")
    : count > 0
      ? t("card.greeting_count", { n: count })
      : t("card.empty");

  function add(): void {
    // The new field is on the page before it takes focus.
    flushSync(() => update({ alternate_greetings: [...alternates, ""] }));
    [...(list.current?.querySelectorAll("textarea") ?? [])].at(-1)?.focus();
  }

  return (
    <DisclosureRow className="yui-greetings" label={t("card.greeting")} value={value}>
      {locked ? <CardLock /> : null}
      <div className="yui-greetings__list" ref={list}>
        <CardField
          id="yui-card-first_mes"
          field="first_mes"
          label={t("card.greeting_n", { n: 1 })}
          rows={2}
          value={card.first_mes}
          disabled={locked}
          onEdit={(text) => update({ first_mes: text })}
        />
        {alternates.map((text, i) => (
          <CardField
            // biome-ignore lint/suspicious/noArrayIndexKey: a row is its position in the list
            key={i}
            id={`yui-card-greeting-${i}`}
            label={t("card.greeting_n", { n: i + 2 })}
            rows={2}
            value={text}
            disabled={locked}
            onEdit={(next) =>
              update({ alternate_greetings: alternates.map((old, at) => (at === i ? next : old)) })
            }
            action={
              <Button
                variant="quiet"
                size="sm"
                className="yui-greetings__remove"
                disabled={locked}
                onClick={() =>
                  update({ alternate_greetings: alternates.filter((_, at) => at !== i) })
                }
              >
                {t("card.greeting_remove")}
              </Button>
            }
          />
        ))}
      </div>
      <div className="yui-row yui-row--action">
        <Button size="sm" className="yui-greetings__add" disabled={locked} onClick={add}>
          {PLUS_GLYPH}
          {t("card.greeting_add")}
        </Button>
      </div>
    </DisclosureRow>
  );
}
