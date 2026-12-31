/** One row per character: its face, name, window state, and an "On the desktop" switch. */

import type { PersonaConfig } from "../../../../../config/validators/persona/types";
import type { Logger } from "../../../../../logger";
import type { PresetEntry } from "../../../../../settings/preset/active-preset";
import { OPEN_PRESET_CAP, type PetWindows } from "../../../../../settings/preset/pet-windows";
import type { PresetRegistry } from "../../../../../settings/preset/preset-registry";
import { Face } from "../../../../../ui/avatar/face";
import { Switch } from "../../../../../ui/controls/switch";
import { t } from "../../../../../ui/i18n";
import { presetDisplayName } from "../../../../../ui/preset-display-name";
import { useSnapshot } from "../../../../../ui/use-snapshot/use-snapshot";
import { useOpenCharacters } from "./use-open-characters";
import "./characters-section.css";

export type WindowsPort = Pick<PetWindows, "get" | "open" | "close" | "subscribe" | "invalidate">;

interface CharacterRowProps {
  entry: PresetEntry;
  display: string;
  main: boolean;
  own: boolean;
  open: boolean;
  full: boolean;
  petWindows: WindowsPort;
  log: Logger;
}

function CharacterRow({
  entry,
  display,
  main,
  own,
  open,
  full,
  petWindows,
  log,
}: CharacterRowProps) {
  const on = main || own || open;
  const capped = !on && full;
  function toggle(): void {
    const wasOpen = petWindows.get().includes(entry.id);
    if (wasOpen) petWindows.close(entry.id);
    else if (!petWindows.open(entry.id)) {
      // Another window took the last place first; the re-read shows the reason without a log.
      petWindows.invalidate();
      return;
    }
    log.info("character_desktop_toggle", { preset: entry.id, on: !wasOpen });
  }
  return (
    // Search owns a row's classes, so the off state rides a data attribute.
    <div className="yui-row yui-chars__row" data-off={on ? undefined : ""}>
      <Face entry={entry} size={28} />
      <div className="yui-row__main">
        <span className="yui-row__label">{display}</span>
        <span className="yui-row__sub yui-chars__reason" hidden={!(capped || (own && !main))}>
          {own ? t("chars.this_window") : t("chars.cap_reason", { cap: OPEN_PRESET_CAP })}
        </span>
      </div>
      <span className="yui-chars__meta">
        {t(main ? "head.main" : on ? "chars.on" : "head.off")}
      </span>
      <Switch
        checked={on}
        disabled={main || own || capped}
        label={t("chars.switch_aria", { name: display })}
        onCheckedChange={toggle}
      />
    </div>
  );
}

interface CharactersSectionProps {
  registry: Pick<PresetRegistry, "get" | "subscribe">;
  petWindows: WindowsPort;
  /** A bound window's own preset; turning it off would close the window showing this list. */
  boundId: string | null;
  getPersona?: () => PersonaConfig | undefined;
  log: Logger;
}

export function CharactersSection({
  registry,
  petWindows,
  boundId,
  getPersona,
  log,
}: CharactersSectionProps) {
  // The registry clones on read, so the box keeps the value until the next notify.
  const { active, list } = useSnapshot(registry.get, registry.subscribe);
  const open = useOpenCharacters(petWindows);
  const full = new Set([active, ...open]).size >= OPEN_PRESET_CAP;
  const persona = getPersona?.();
  return list.map((entry) => (
    <CharacterRow
      key={entry.id}
      entry={entry}
      display={presetDisplayName(entry, { persona })}
      main={entry.id === active}
      own={entry.id === boundId}
      open={open.includes(entry.id)}
      full={full}
      petWindows={petWindows}
      log={log}
    />
  ));
}
