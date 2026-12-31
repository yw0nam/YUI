/** Wires the pet window's hit test, click-through, gaze, reaction marks and relation-shift staging. */

import type { ConfigStore } from "../../config/store";
import { type wireRelationShift, wireShiftStaging } from "../../features/relation-shift";
import { createClickThroughTray, wireClickThrough } from "../../features/step-aside";
import { type CursorSource, createCursorSource } from "../../io/window/pet/cursor-source";
import type { HitTestController } from "../../io/window/pet/hit-test";
import type { Renderer } from "../../renderer";
import type { ClickThroughSettings } from "../../settings/panels/click-through-settings";
import type { SettingsStores } from "../../settings/settings-stores";
import { wireGaze, wireHitTest, wireReactionMarks } from "./wire-stage";

export function wirePetSenses(deps: {
  config: Pick<ConfigStore, "get">;
  root: HTMLElement;
  stage: HTMLElement;
  overlay: HTMLElement;
  renderer: Renderer;
  clickThroughSettings: ClickThroughSettings;
  settings: Pick<
    SettingsStores,
    "gazeSettings" | "reactionMarksSettings" | "dominantHandSettings" | "relationsSwitch"
  >;
  relationShift: Pick<ReturnType<typeof wireRelationShift>, "setStaging">;
  register: (dispose: () => void) => void;
}): { cursor: CursorSource; hitTest: HitTestController; gaze: ReturnType<typeof wireGaze> } {
  const { renderer, register } = deps;
  const cursor = createCursorSource({
    getIntervalMs: () => deps.config.get().avatar.hit_test.poll_interval_ms,
  });
  const hitTest = wireHitTest({
    root: deps.root,
    renderer,
    cursor,
    getConfig: () => deps.config.get().avatar.hit_test,
    passthrough: deps.clickThroughSettings.get().enabled,
  });
  register(hitTest.stop);
  register(
    wireClickThrough({
      store: deps.clickThroughSettings,
      hitTest,
      tray: createClickThroughTray(),
    }),
  );
  const gaze = wireGaze({
    renderer,
    gazeSettings: deps.settings.gazeSettings,
    cursor,
    register,
  });
  wireReactionMarks({
    renderer,
    reactionMarksSettings: deps.settings.reactionMarksSettings,
    dominantHandSettings: deps.settings.dominantHandSettings,
    register,
  });
  const shiftStaging = wireShiftStaging({
    root: deps.root,
    stage: deps.stage,
    overlay: deps.overlay,
    renderer,
    relationsSwitch: deps.settings.relationsSwitch,
    register,
  });
  deps.relationShift.setStaging(shiftStaging);
  return { cursor, hitTest, gaze };
}
