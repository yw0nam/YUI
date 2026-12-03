/** The reasoning disclosure as drawn: the chevron + label summary and the text with its live pulse. */

import { clsx } from "clsx";
import { useSyncExternalStore } from "react";
import { Glyph } from "../glyph/glyph";
import { CHEVRON_PATHS, LINE_ATTRS } from "../glyph/glyph-markup";
import { type Locale, t } from "../i18n";
import type { DrawStore } from "../react-root/draw-store";

export interface ReasoningDisclosureDraw {
  /** The reasoning text so far; empty while nothing shows. */
  text: string;
  /** The cycle is streaming; the text carries the live pulse. */
  live: boolean;
  /** Changes on a locale switch, so the label renders again. */
  locale: Locale;
}

interface ReasoningDisclosureViewProps {
  store: DrawStore<ReasoningDisclosureDraw>;
}

export function ReasoningDisclosureView({ store }: ReasoningDisclosureViewProps) {
  const { text, live } = useSyncExternalStore(store.subscribe, store.get);
  return (
    <>
      <summary>
        <Glyph attrs={{ ...LINE_ATTRS, strokeWidth: "2" }} paths={CHEVRON_PATHS} />
        <span className="yui-bubble__think-label">{t("think.chip")}</span>
      </summary>
      <p className={clsx("yui-bubble__think-text", live && "is-live")}>{text}</p>
    </>
  );
}
