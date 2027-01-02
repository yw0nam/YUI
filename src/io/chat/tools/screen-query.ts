/** Answers a screen query from the live monitors and a screenshot. */
import type { CaptureFailureReason, ScreenPoint, ScreenRect } from "../../../contract";
import type { ScreenCapturer } from "../../window/capture/screen-source-provider";
import type { ReadFootprint } from "../../window/geometry/footprint";
import {
  monitorAtLogical,
  monitorUnderFeet,
  type ScreenMonitor,
  type ScreenWindow,
} from "../../window/geometry/screen-geometry";
import { oneLine, quoted } from "../one-line";
import type { ClientToolResult } from "./client-tools";

export interface ScreenQueryPorts {
  allowRequests(): boolean;
  getWindow(): Pick<ScreenWindow, "frame"> | null;
  listMonitors(): Promise<ScreenMonitor[]>;
  capturer: Pick<ScreenCapturer, "capture" | "captureAt">;
  footprint: ReadFootprint;
  /** How far her feet may sit from a floor and still stand on it (walk.floor_tolerance_px). */
  floorTolerancePx(): number;
}

function isDisplayNumber(value: unknown, count: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < count;
}

/** The centre of a rect in screen points. */
function centre(rect: ScreenRect): ScreenPoint {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

/** How a failed capture is reported to the model. */
function formatFailure(reason: CaptureFailureReason): string {
  return reason === "screen_recording_denied"
    ? "error: screen recording permission is off"
    : `error: ${reason}`;
}

/** A screenshot of the front window or of display `monitor`; the display falls back to her feet or window centre. */
export async function queryScreen(
  ports: ScreenQueryPorts,
  monitor?: unknown,
  source: "front_window" | "monitor" = "monitor",
): Promise<ClientToolResult> {
  if (!ports.allowRequests()) return "error: screen capture is off";
  try {
    if (source === "front_window") {
      const capture = await ports.capturer.capture({ kind: "front_window" });
      if (!capture.ok) return formatFailure(capture.reason);
      let text = "screenshot of front_window";
      if (capture.window) {
        const app = oneLine(capture.window.app);
        const title = capture.window.title ? oneLine(capture.window.title) : "";
        text =
          title && title !== app
            ? `screenshot of front_window ${app} — ${quoted(title)}`
            : `screenshot of front_window ${app}`;
      }
      return { text, images: [capture.data_url] };
    }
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
      const footprint = await ports.footprint();
      const byFeet = footprint
        ? monitorUnderFeet(monitors, footprint.feet, ports.floorTolerancePx())
        : null;
      if (byFeet) {
        point = centre(byFeet.bounds);
        holder = byFeet;
      } else {
        point = centre(await win!.frame());
        holder = monitorAtLogical(monitors, point.x, point.y);
      }
    }
    if (!holder) return "error: screen capture failed";
    const capture = await ports.capturer.captureAt(point, holder.scaleFactor);
    if (!capture.ok) return formatFailure(capture.reason);
    return {
      text: `screenshot of display ${monitors.indexOf(holder)}`,
      images: [capture.data_url],
    };
  } catch (error) {
    return `error: ${error instanceof Error ? error.message : String(error)}`;
  }
}
