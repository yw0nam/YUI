/** Reset to default: the first press asks, the second one drops the user's own card. */

import { useArmedRemove } from "../../../../../ui/controls/armed-remove/use-armed-remove";
import { Button } from "../../../../../ui/controls/button/button";
import { t } from "../../../../../ui/i18n";

const ID = "card";

interface CardResetProps {
  /** Off while the default card is in use. */
  disabled: boolean;
  onReset(): void;
}

export function CardReset({ disabled, onReset }: CardResetProps) {
  const { armedId, arm, disarm } = useArmedRemove({ buttonSelector: ".yui-card-reset" });
  const armed = armedId === ID && !disabled;
  return (
    <div className="yui-row yui-row--action">
      <Button
        className="yui-card-reset"
        variant={armed ? "danger" : "soft"}
        size="sm"
        disabled={disabled}
        onClick={() => {
          if (!armed) return arm(ID);
          disarm();
          onReset();
        }}
      >
        {t(armed ? "card.reset_confirm" : "card.reset")}
      </Button>
    </div>
  );
}
