/** What an allowed request can do, behind the warn icon. */

import { Icon } from "../../../../ui/glyph/icon/icon";

interface RiskLineProps {
  text: string;
}

export function RiskLine({ text }: RiskLineProps) {
  return (
    <p className="yui-ask-card__risk">
      <Icon name="warn" size={22} />
      <span>{text}</span>
    </p>
  );
}
