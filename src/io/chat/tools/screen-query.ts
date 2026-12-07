/** Answers a screen query from the live monitors and a screenshot. */
import type { ScreenPoint, ScreenRect } from "../../../contract";
import type { ScreenCapturer } from "../../window/capture/screen-source-provider";
import type { ReadFootprint } from "../../window/geometry/footprint";
import {
  FLOOR_LINE_TOLERANCE_PX,
  monitorAtLogical,
  monitorWithFloorAt,
  type ScreenMonitor,
  type ScreenWindow,
} from "../../window/geometry/screen-geometry";
import type { ClientToolResult } from "./client-tools";

export interface ScreenQueryPorts {
  allowRequests(): boolean;
  getWindow(): Pick<ScreenWindow, "frame"> | null;
  listMonitors(): Promise<ScreenMonitor[]>;
  capturer: Pick<ScreenCapturer, "captureAt">;
  footprint?: ReadFootprint;
}

function isDisplayNumber(value: unknown, count: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < count;
}

/** The centre of a rect in screen points. */
function centre(rect: ScreenRect): ScreenPoint {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

/** A screenshot of display `monitor`, or of the display under her feet (falling back to the pet window's centre) when absent. */
export async function queryScreen(
  ports: ScreenQueryPorts,
  monitor?: unknown,
): Promise<ClientToolResult> {
  if (!ports.allowRequests()) return "error: screen capture is off";
  try {
    const monitors = await ports.listMonitors();
    if (monitor !== undefined && !isDisplayNumber(monitor, monitors.length)) {
      return "error: invalid field monitor";
    }
    const chosen = monitor === undefined ? undefined : monitors[monitor as number];
    const win = chosen ? null : ports.getWindow();
    if (!chosen && !win) return "error: unsupported";
    let point: ScreenPoint;
    let holder: ScreenMonitor | null;
    if (chosen) {
      point = centre(chosen.bounds);
      holder = chosen;
    } else {
      const footprint = (await ports.footprint?.()) ?? null;
      const byFeet =
        footprint &&
        (monitorWithFloorAt(
          monitors,
          footprint.feet,
          (below) => Math.abs(below) <= FLOOR_LINE_TOLERANCE_PX,
        ) ??
          monitorAtLogical(monitors, footprint.feet.x, footprint.feet.y));
      if (footprint && byFeet) {
        point = footprint.feet;
        holder = byFeet;
      } else {
        point = centre(await win!.frame());
        holder = monitorAtLogical(monitors, point.x, point.y);
      }
    }
    if (!holder) return "error: screen capture failed";
    const capture = await ports.capturer.captureAt(point, holder.scaleFactor);
    if (capture === "blocked") return "error: screen recording permission is off";
    if (!capture) return "error: screen capture failed";
    return {
      text: `screenshot of display ${monitors.indexOf(holder)}`,
      images: [capture.data_url],
    };
  } catch (error) {
    return `error: ${error instanceof Error ? error.message : String(error)}`;
  }
}
