/** What stands in a pill's place in a menu of rows: its choices, or the question one of them asks. */

import type { MenuRowChoice } from "../../../io/bridge/settings-bridge";
import { Button } from "../../../ui/controls/button/button";
import { Icon } from "../../../ui/glyph/icon/icon";
import type { IconName } from "../../../ui/glyph/icon/icon-art";
import { t } from "../../../ui/i18n";

interface ChoicesRowProps {
  id: string;
  label: string;
  icon?: IconName;
  choices: readonly MenuRowChoice[];
}

export function ChoicesRow({ id, label, icon, choices }: ChoicesRowProps) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: the row the menu's CSS lays out like a pill; a fieldset adds its own box
    <div
      className="yui-cmenu__plate-row yui-cmenu__confirm yui-cmenu__choices"
      data-id={id}
      role="group"
      aria-label={label}
    >
      {icon && <Icon name={icon} size={24} />}
      {choices.map((choice) => (
        <Button key={choice.id} size="sm" data-id={choice.id}>
          {choice.label}
        </Button>
      ))}
    </div>
  );
}

interface QuestionRowProps {
  choice: MenuRowChoice;
}

export function QuestionRow({ choice }: QuestionRowProps) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: the row the menu's CSS lays out like a pill; a fieldset adds its own box
    <div
      className="yui-cmenu__plate-row yui-cmenu__confirm yui-cmenu__question"
      data-id={choice.id}
      role="group"
      aria-label={`${choice.question} ${choice.note}`}
    >
      <p className="yui-cmenu__asks">{choice.question}</p>
      <p className="yui-cmenu__note">{choice.note}</p>
      <div className="yui-cmenu__answers">
        <Button size="sm" data-act="cancel">
          {t("character_menu.cancel")}
        </Button>
        <Button size="sm" variant="danger" data-act="sure">
          {choice.confirm}
        </Button>
      </div>
    </div>
  );
}
