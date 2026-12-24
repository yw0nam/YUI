/** The notebook's menu as rows: what is wrong or what she does now, then pause, delete, this app and Settings. */

import type { ForgetSpan } from "../../../io/activity/forget";
import type { MenuRow, MenuRows } from "../../../io/bridge/settings-bridge";
import type { IconName } from "../../../ui/glyph/icon/icon-art";
import { t } from "../../../ui/i18n";
import type { Trouble } from "./trouble";

export interface SignMenuInput {
  paused: boolean;
  trouble: Trouble | null;
  /** The delete running now, or how the last one ended. */
  forget: "idle" | "deleting" | "failed" | ForgetSpan;
  /** The app in front before the menu opened, and whether it is left out. */
  app: { name: string; excluded: boolean } | null;
  announcement: string;
}

const row = (id: string, icon: IconName, label: string, more: Partial<MenuRow> = {}): MenuRow => ({
  id,
  icon,
  label,
  ...more,
});

/** What the delete tells: nothing at rest. */
export const forgetText = (forget: SignMenuInput["forget"]): string | undefined => {
  if (forget === "idle") return undefined;
  if (forget === "deleting") return t("noticing.forgetting");
  return t(forget === "failed" ? "noticing.forget_failed" : `noticing.forgot_${forget}`);
};

function forgetRow(forget: SignMenuInput["forget"]): MenuRow {
  const value = forgetText(forget);
  const choice = (id: ForgetSpan) => ({
    id,
    label: t(`noticing.forget_${id}`),
    question: t(`noticing.forget_${id}_question`),
    note: t("noticing.forget_note"),
    confirm: t("noticing.delete_go"),
  });
  return row("forget", "bin", t("noticing.forget"), {
    ...(value === undefined ? {} : { value }),
    ...(forget === "failed" ? { tone: "failed" } : {}),
    ...(forget === "deleting" ? {} : { choices: [choice("hour"), choice("all")] }),
  });
}

export function signMenu({ paused, trouble, forget, app, announcement }: SignMenuInput): MenuRows {
  return {
    label: t("noticing.menu_label"),
    ...(trouble ? {} : { status: t(paused ? "noticing.sign_paused" : "noticing.sign_on") }),
    rows: [
      ...(trouble
        ? [
            row("fix", trouble.passing ? "focus" : "note-fail", trouble.text, {
              ...(trouble.fix === undefined && trouble.rest === undefined
                ? {}
                : { value: trouble.fix ?? trouble.rest }),
              tone: "trouble",
              ...(trouble.kind === "unreachable" ? {} : { closes: true as const }),
            }),
          ]
        : []),
      paused
        ? row("pause", "play", t("noticing.resume"))
        : row("pause", "pause", t("noticing.pause")),
      forgetRow(forget),
      ...(app
        ? [
            row("app", "hide", t(app.excluded ? "noticing.include_app" : "noticing.exclude_app"), {
              value: app.name,
            }),
          ]
        : []),
      row("settings", "gear", t("character_menu.settings"), { closes: true }),
    ],
    announcement,
  };
}
