/** open-apps.test.ts — what the open-apps loader reads from `list_windows` and when it lists nothing. */

import { describe, expect, it, vi } from "vitest";
import type { WindowRect } from "../../../../contract/types";
import { listOpenApps } from "./open-apps";

const rect = (ownerName: string | null, ownLabel: string | null = null): WindowRect => ({
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  name: null,
  ownerName,
  pid: 1,
  windowNumber: 1,
  ownLabel,
});

describe("listOpenApps", () => {
  it("returns an empty list outside Tauri without invoking the command", async () => {
    const invoke = vi.fn<(cmd: "list_windows") => Promise<readonly WindowRect[]>>();
    await expect(listOpenApps({ isTauri: () => false, invoke })).resolves.toEqual([]);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("lists trimmed owner names once, skipping Threads windows and blank names", async () => {
    const invoke = vi.fn<(cmd: "list_windows") => Promise<readonly WindowRect[]>>(async () => [
      rect(" Safari "),
      rect("Safari"),
      rect("Blender", "threads"),
      rect("   "),
      rect(null),
      rect("OBS Studio"),
    ]);
    await expect(listOpenApps({ isTauri: () => true, invoke })).resolves.toEqual([
      "Safari",
      "OBS Studio",
    ]);
    expect(invoke).toHaveBeenCalledExactlyOnceWith("list_windows");
  });

  it("returns an empty list when the command rejects", async () => {
    const invoke = vi.fn<(cmd: "list_windows") => Promise<readonly WindowRect[]>>(async () => {
      throw new Error("list_windows failed");
    });
    await expect(listOpenApps({ isTauri: () => true, invoke })).resolves.toEqual([]);
  });
});
