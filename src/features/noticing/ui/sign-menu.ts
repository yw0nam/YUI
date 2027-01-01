/** The notebook's menu as rows: what is wrong or what she does now, then pause, picture, delete, this app and Settings. */

import type { ForgetSpan } from "../../../io/activity/forget";
import type { MenuRow, MenuRows } from "../../../io/bridge/settings-bridge";
import type { WindowPictureState } from "../../../settings/noticing/noticing-settings";
import { formatLastPicture, type NoticingLastPicture } from "../../../ui/chips/noticing-tell";
import type { IconName } from "../../../ui/glyph/icon/icon-art";
import { t } from "../../../ui/i18n";
import type { Trouble } from "./trouble";

export interface SignMenuInput {
  paused: boolean;
  trouble: Trouble | null;
  /** Whether window pictures can be sent now, or why not. */
  picture: WindowPictureState;
  /** Whether every-message screen sharing is currently on. */
  everyMessageShare: boolean;
  /** The last picture the model read, if any. */
  lastPicture: NoticingLastPicture | null;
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

function pictureRow(picture: WindowPictureState, appName: string | undefined): MenuRow | null {
  if (picture === "unsupported") return null;
  const label = t("noticing.menu_pic_label");
  if (picture === "setup") {
    return row("picture", "capture", label, {
      value: t("noticing.menu_pic_setup"),
      closes: true,
    });
  }
  const checked: MenuRow["checked"] = picture === "on" ? true : picture === "off" ? false : "mixed";
  const value =
    picture === "excluded" && appName !== undefined
      ? t("noticing.menu_pic_excluded", { app: appName })
      : t(`noticing.menu_pic_${picture}`);
  return row("picture", "capture", label, { value, checked });
}

/** The remembering state words: paused, remembering with pictures, or remembering. */
export function signStateText(paused: boolean, picture: WindowPictureState): string {
  if (paused) return t("noticing.sign_paused");
  return t(picture === "on" ? "noticing.sign_on_pic" : "noticing.sign_on");
}

function statusOf(
  paused: boolean,
  picture: WindowPictureState,
  everyMessageShare: boolean,
): string {
  if (paused && everyMessageShare) return t("noticing.announce_paused_every");
  if (!paused && (picture === "off" || picture === "setup") && everyMessageShare) {
    return t("noticing.announce_pic_off_every");
  }
  return signStateText(paused, picture);
}

export function signMenu({
  paused,
  trouble,
  picture,
  everyMessageShare,
  lastPicture,
  forget,
  app,
  announcement,
}: SignMenuInput): MenuRows {
  const pic = pictureRow(picture, app?.name);
  const everyOffStatus =
    everyMessageShare && (picture === "off" || picture === "setup")
      ? t("noticing.announce_pic_off_every")
      : undefined;
  return {
    label: t("noticing.menu_label"),
    ...(trouble
      ? everyOffStatus === undefined
        ? {}
        : { status: everyOffStatus }
      : {
          status: statusOf(paused, picture, everyMessageShare),
          ...(lastPicture ? { substatus: formatLastPicture(lastPicture) } : {}),
        }),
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
      ...(pic ? [pic] : []),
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
