/** The character's name: one value in the registry and the card, written when the field commits. */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cardName } from "../../../../../io/chat/card/resolve-card";
import { renameCharacter } from "../../../../../settings/preset/character-rename";
import type { PresetRegistry } from "../../../../../settings/preset/preset-registry";
import { Row } from "../../../../../ui/controls/row/row";
import { t } from "../../../../../ui/i18n";
import { setValue } from "../../sections/set-value/set-value";
import type { CardEdit } from "./card-edit";
import { presetEntry } from "./card-entry";

interface NameRowProps {
  edit: CardEdit;
  /** Renames the preset; absent where the panel edits no preset list. */
  registry?: Pick<PresetRegistry, "rename">;
}

export function NameRow({ edit, registry }: NameRowProps) {
  const field = useRef<HTMLInputElement>(null);
  const [invalid, setInvalid] = useState<boolean | undefined>(undefined);
  // Set before the stores notify, so a redraw inside a refused rename keeps what was typed.
  const refused = useRef(false);
  const { card, own, update } = edit;
  const name = cardName(card, presetEntry());

  // A reset card takes the refused name with it.
  useLayoutEffect(() => {
    if (own) return;
    refused.current = false;
    setInvalid(undefined);
  }, [own]);
  useLayoutEffect(() => {
    if (!refused.current) setValue(field.current, name);
  });

  const commit = useCallback(() => {
    if (!field.current) return;
    refused.current = true;
    const ok = renameCharacter({
      entry: presetEntry(),
      name: field.current.value,
      registry,
      allowBlankDefault: true,
      updateCardName: (next) => update({ name: next }),
    });
    refused.current = !ok;
    setInvalid(!ok);
  }, [registry, update]);

  // React's onChange fires on every key; the native event fires once, when the field commits.
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.addEventListener("change", commit);
    return () => el.removeEventListener("change", commit);
  }, [commit]);

  return (
    <Row
      className={invalid ? "yui-input-row is-invalid" : "yui-input-row"}
      htmlFor="yui-card-name"
      label={t("card.name")}
    >
      <div className="yui-input-wrap">
        <input
          ref={field}
          className="yui-ep-input"
          id="yui-card-name"
          type="text"
          aria-invalid={invalid}
          spellCheck={false}
          autoComplete="off"
          data-card-field="name"
          onBlur={() => {
            if (!refused.current) setValue(field.current, name);
          }}
        />
      </div>
    </Row>
  );
}
