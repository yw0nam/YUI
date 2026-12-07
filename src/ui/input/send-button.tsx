/** The input row's end control: stop while a turn runs, send otherwise. */

import { clsx } from "clsx";
import type { MouseEvent } from "react";
import { Glyph } from "../glyph/glyph";
import { LINE_ATTRS } from "../glyph/glyph-markup";
import { t } from "../i18n";

const STOP_ATTRS = { viewBox: "0 0 24 24" };

interface SendButtonProps {
  busy: boolean;
  ready?: boolean;
  onStop(): void;
}

export function SendButton({ busy, ready = false, onStop }: SendButtonProps) {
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
    <button
      className={clsx("yui-input__btn yui-input__send", !busy && ready && "is-ready")}
      type={mode === "send" ? "submit" : "button"}
      data-mode={mode}
      aria-label={t(mode === "stop" ? "aria.stop" : "aria.send")}
      onClick={handleClick}
      onMouseDown={keepFieldFocus}
    >
      <span className="icon-send" aria-hidden="true">
        <Glyph attrs={LINE_ATTRS} paths='<path d="M12 19V5M6 11l6-6 6 6"/>' />
      </span>
      <span className="icon-stop" aria-hidden="true">
        <Glyph
          attrs={STOP_ATTRS}
          paths='<rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor"/>'
        />
      </span>
    </button>
  );
}
