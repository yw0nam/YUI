/** Where the Character menu window goes for her: her window and work area in screen points, her head and chest in her window's px. */

import type { CharacterMenu } from "../../../io/bridge/settings-bridge";
import {
  monitorAtLogical,
  type ScreenMonitor,
  type ScreenWindow,
} from "../../../io/window/geometry/screen-geometry";
import type { Renderer } from "../../../renderer";

export type MenuPlacementRead = Pick<
  Extract<CharacterMenu, { type: "open" }>,
  "frame" | "workArea" | "head" | "nameTop" | "chest"
>;

export async function readMenuPlacement(deps: {
  renderer: Pick<Renderer, "getTapPoints" | "getSilhouetteBounds">;
  locomotion: {
    frame: {
      frameWindow(): Pick<ScreenWindow, "frame">;
      listMonitors(): Promise<ScreenMonitor[]>;
    };
  };
}): Promise<MenuPlacementRead> {
  const win = deps.locomotion.frame.frameWindow();
  const [frame, monitors] = await Promise.all([win.frame(), deps.locomotion.frame.listMonitors()]);
  const monitor = monitorAtLogical(monitors, frame.x + frame.width / 2, frame.y + frame.height / 2);
  if (!monitor) throw new Error("no monitor under her window");
  const tap = deps.renderer.getTapPoints();
  const silhouette = deps.renderer.getSilhouetteBounds();
  return {
    frame,
    workArea: monitor.workArea,
    head: tap?.head?.y ?? frame.height * 0.4,
    nameTop: silhouette?.top ?? frame.height * 0.25,
    chest: tap?.chest ?? { x: frame.width / 2, y: frame.height / 2 },
  };
}
