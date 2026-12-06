/**
 * The settings window's character header: one button per character with its face, name, and
 * window state. A click hands the preset to edit to `onPick`; a character in no window is dimmed and
 * stays editable.
 */

import type { Card, PersonaConfig } from "../../../../config/validators/persona/types";
import type { PresetEntry } from "../../../../settings/preset/active-preset";
import { avatarEl } from "../../../../ui/avatar/avatar";
import { t } from "../../../../ui/i18n";
import { presetDisplayName } from "../../../../ui/preset-display-name";
import { usePrepended } from "../../../../ui/use-prepended/use-prepended";
import { characterMeta } from "./character-meta";

function Item(p: {
  entry: PresetEntry;
  display: string;
  off: boolean;
  current: boolean;
  meta: string;
  onClick(): void;
}) {
  // The face, mounted as a vanilla element the re-renders keep in place.
  const { host: item } = usePrepended<HTMLButtonElement>(() => avatarEl(p.entry, 28), [p.entry]);
  return (
    <button
      ref={item}
      type="button"
      className={p.off ? "yui-chead__item is-off" : "yui-chead__item"}
      data-preset-id={p.entry.id}
      aria-current={p.current}
      onClick={p.onClick}
    >
      <span className="yui-chead__text">
        <span className="yui-chead__name">{p.display}</span>
        <span className="yui-chead__meta">{p.meta}</span>
      </span>
    </button>
  );
}

export function CharacterHeader(p: {
  /** The preset the window edits. */
  shownId: string;
  list: readonly PresetEntry[];
  main: string;
  isOpen: (id: string) => boolean;
  editedCard?: Pick<Card, "name"> | null;
  getPersona?: () => PersonaConfig | undefined;
  onPick: (id: string) => void;
}) {
  const persona = p.getPersona?.();
  return (
    // biome-ignore lint/a11y/useSemanticElements: the header row the preset header's CSS styles
    <div className="yui-chead" role="group" aria-label={t("chars.section")}>
      {p.list.map((entry) => {
        const { state, line } = characterMeta({
          id: entry.id,
          main: p.main,
          isOpen: p.isOpen,
        });
        const display = presetDisplayName(entry, {
          card: entry.id === p.shownId ? p.editedCard : undefined,
          persona,
        });
        return (
          <Item
            key={entry.id}
            entry={entry}
            display={display}
            off={state === "off"}
            current={entry.id === p.shownId}
            meta={line}
            onClick={() => {
              if (entry.id !== p.shownId) p.onPick(entry.id);
            }}
          />
        );
      })}
    </div>
  );
}
