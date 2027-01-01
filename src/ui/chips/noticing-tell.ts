/** What the noticing feature hands the status label for the notebook above her head. */

import { getLocale, t } from "../i18n";

export interface NoticingLastPicture {
  app: string;
  at: number;
}

export interface NoticingTell {
  look: "on" | "pic" | "paused" | "trouble";
  /** The words its detail reveals. */
  text: string;
  /** What is wrong needs the user, so the label takes the failure edge. */
  danger: boolean;
  /** The fix beside the words. */
  action?: { label: string; onClick: () => void };
  menuOpen: boolean;
  /** Noticing stands in for the screen changes, so the eye steps aside. */
  coversScreen: boolean;
  /** The last front-window picture the model read; null while none. */
  lastPicture?: NoticingLastPicture | null;
}

export interface NoticingTellSource {
  /** Null while noticing is off. */
  get(): NoticingTell | null;
  subscribe(cb: () => void): () => void;
  /** A press on the notebook. */
  onPress(button: HTMLElement): void;
}

const AGO_STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

/** "Last picture: VS Code, just now" / "Last picture: VS Code, 2 min. ago". */
export function formatLastPicture(picture: NoticingLastPicture, now = Date.now()): string {
  const ago = now - picture.at;
  const step = AGO_STEPS.find(([, ms]) => ago >= ms);
  const when = step
    ? new Intl.RelativeTimeFormat(getLocale(), { style: "short" }).format(
        -Math.floor(ago / step[1]),
        step[0],
      )
    : t("noticing.ago_now");
  return t("noticing.last_pic", { app: picture.app, ago: when });
}
