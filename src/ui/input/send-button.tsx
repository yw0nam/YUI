/** The input row's end control: a soft stop while a turn runs, the filled send otherwise. */

import type { MouseEvent } from "react";
import { Button } from "../controls/button/button";
import { Glyph } from "../glyph/glyph";
import { BOLD_ICON_ATTRS, FILL_ICON_ATTRS } from "../glyph/glyph-markup";
import { t } from "../i18n";

interface SendButtonProps {
  busy: boolean;
  onStop(): void;
}

export function SendButton({ busy, onStop }: SendButtonProps) {
  const mode = busy ? "stop" : "send";

  // Stop acts on a click; send passes through as type=submit. A mode change the action
  // itself causes must not turn the same click into a submit, hence the preventDefault.
  function handleClick(e: MouseEvent): void {
    if (mode === "send") return;
    e.preventDefault();
    onStop();
  }

  // A button takes focus on click; the field keeps it.
  function keepFieldFocus(e: MouseEvent): void {
    e.preventDefault();
  }

  return (
    <Button
      className="yui-input__send"
      variant={busy ? "soft" : "primary"}
      iconOnly
      type={busy ? "button" : "submit"}
      data-mode={mode}
      aria-label={t(busy ? "aria.stop" : "aria.send")}
      onClick={handleClick}
      onMouseDown={keepFieldFocus}
    >
      {busy ? (
        <Glyph
          attrs={FILL_ICON_ATTRS}
          paths='<rect x="6" y="6" width="12" height="12" rx="2.5"/>'
        />
      ) : (
        <Glyph attrs={BOLD_ICON_ATTRS} paths='<path d="M12 19V5M6 11l6-6 6 6"/>' />
      )}
    </Button>
  );
}
