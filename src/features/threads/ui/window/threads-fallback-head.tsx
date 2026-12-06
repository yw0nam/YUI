/** The Threads window's static head above a render-failure fallback: its title, the window drag and its ×. */

import type { PointerEvent } from "react";
import { t } from "../../../../ui/i18n";
import { CloseButton } from "./close-button";

export interface ThreadsFallbackHeadProps {
  onClose(): void;
  /** A press on the head outside its buttons, the window's drag. */
  onHeadPointerDown(event: globalThis.PointerEvent): void;
}

export function ThreadsFallbackHead({ onClose, onHeadPointerDown }: ThreadsFallbackHeadProps) {
  return (
    <header
      className="yui-threads__head"
      onPointerDown={(e: PointerEvent) => {
        if (!(e.target as Element).closest("button")) onHeadPointerDown(e.nativeEvent);
      }}
    >
      <h1>{t("threads.title")}</h1>
      <CloseButton onClose={onClose} />
    </header>
  );
}
