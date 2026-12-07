// @vitest-environment jsdom
/**
 * Pet-window native file drop tests at Seam 4: drop cue, inspect-without-grant,
 * composer pills, presetId lookup at send time, and grant activation before submit.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { guardrailsFixture } from "../../../config/load-test-helpers";
import type { AttachedFileContext, DroppedInspectItem } from "../../../contract/local-access";
import type { FileDropEvent, SubscribeFileDrop } from "../../../io/window/file-drop/file-drop";
import { setLocale } from "../../../ui/i18n";
import { createSurfaces } from "../../../ui/surfaces/surfaces";
import { noTool } from "../../../ui/surfaces/test-helpers";
import { wirePetFileDrop } from "./wire-pet-file-drop";

const LIMITS = guardrailsFixture().attachments;

const NOTES_PATH = "/Users/me/notes.md";
const REPORT_DIR_PATH = "/Users/me/Q4-Report";

const NOTES: DroppedInspectItem = {
  id: "drop-1",
  name: "notes.md",
  kind: "file",
  display_path: "~/notes.md",
};

const REPORT_DIR: DroppedInspectItem = {
  id: "drop-2",
  name: "Q4-Report",
  kind: "folder",
  display_path: "~/Q4-Report",
};

function flush(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

describe("wirePetFileDrop", () => {
  let mount: HTMLElement;
  let surfaces: ReturnType<typeof createSurfaces>;
  let emitDrop: (e: FileDropEvent) => void;
  let unlisten: ReturnType<typeof vi.fn<() => void>>;
  let subscribeFileDrop: SubscribeFileDrop;
  let takeDropped: ReturnType<typeof vi.fn<() => Promise<DroppedInspectItem[]>>>;
  let grantDropped: ReturnType<
    typeof vi.fn<(presetId: string, ids: string[]) => Promise<AttachedFileContext[]>>
  >;

  beforeEach(() => {
    setLocale("en");
    mount = document.createElement("div");
    document.body.appendChild(mount);
    surfaces = createSurfaces({ tool: noTool, mount, enableFileAttachments: true });
    surfaces.setAttachmentLimits(LIMITS);

    emitDrop = () => {};
    unlisten = vi.fn<() => void>();
    subscribeFileDrop = vi.fn(async (handler) => {
      emitDrop = handler;
      return unlisten;
    });
    takeDropped = vi.fn(async () => [NOTES, REPORT_DIR]);
    grantDropped = vi.fn(async (_presetId, ids) =>
      ids.map((id) => ({
        kind: id === REPORT_DIR.id ? ("folder" as const) : ("file" as const),
        path: id === REPORT_DIR.id ? REPORT_DIR_PATH : NOTES_PATH,
      })),
    );
  });

  afterEach(() => {
    surfaces.dispose();
    mount.remove();
    setLocale("en");
  });

  it("shows the drop cue on enter and hides it on leave", async () => {
    const handle = wirePetFileDrop({
      subscribeFileDrop,
      client: { takeDropped, grantDropped },
      input: surfaces,
      presetId: () => "default",
    });
    await flush();

    emitDrop({ type: "enter", paths: [NOTES_PATH] });
    const cue = mount.querySelector<HTMLElement>(".yui-drop-cue");
    expect(cue).not.toBeNull();
    expect(cue?.hidden).toBe(false);
    expect(cue?.classList.contains("is-active")).toBe(true);
    expect(cue?.textContent).toBe("Drop to attach · read access starts when sent");

    emitDrop({ type: "leave" });
    expect(cue?.hidden).toBe(true);
    expect(cue?.classList.contains("is-active")).toBe(false);
    handle.dispose();
  });

  it("inspects dropped paths, opens the composer, renders file and folder pills, and grants nothing before send", async () => {
    const handle = wirePetFileDrop({
      subscribeFileDrop,
      client: { takeDropped, grantDropped },
      input: surfaces,
      presetId: () => "default",
    });
    await flush();

    expect(surfaces.isInputOpen()).toBe(false);
    emitDrop({ type: "enter", paths: [NOTES_PATH, REPORT_DIR_PATH] });
    emitDrop({ type: "drop", paths: [NOTES_PATH, REPORT_DIR_PATH] });
    await flush();

    expect(mount.querySelector<HTMLElement>(".yui-drop-cue")?.hidden).toBe(true);
    expect(takeDropped).toHaveBeenCalledTimes(1);
    expect(grantDropped).not.toHaveBeenCalled();
    expect(surfaces.isInputOpen()).toBe(true);

    const labels = [...mount.querySelectorAll(".yui-input__thread-label")].map(
      (el) => el.textContent,
    );
    expect(labels).toEqual(["File · notes.md", "Folder · Q4-Report"]);

    const removeFolder = mount.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove Q4-Report"]',
    );
    removeFolder?.click();
    expect(
      [...mount.querySelectorAll(".yui-input__thread-label")].map((el) => el.textContent),
    ).toEqual(["File · notes.md"]);
    expect(grantDropped).not.toHaveBeenCalled();
    handle.dispose();
  });

  it("activates grants with the current presetId on send and passes AttachedFileContext to onSubmit", async () => {
    let activePreset = "preset-a";
    const handle = wirePetFileDrop({
      subscribeFileDrop,
      client: { takeDropped, grantDropped },
      input: surfaces,
      presetId: () => activePreset,
    });
    const submitted = vi.fn();
    surfaces.onSubmit(submitted);
    await flush();

    takeDropped.mockResolvedValueOnce([NOTES]);
    emitDrop({ type: "drop", paths: [NOTES_PATH] });
    await flush();

    activePreset = "preset-b";
    const form = mount.querySelector<HTMLFormElement>(".yui-input")!;
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();

    expect(grantDropped).toHaveBeenCalledWith("preset-b", [NOTES.id]);
    expect(submitted).toHaveBeenCalledWith("", [], [], undefined, [
      { kind: "file", path: NOTES_PATH },
    ]);
    expect(surfaces.getFileAttachments()).toEqual([]);
    handle.dispose();
  });

  it("activateBeforeSend skips grantDropped when given no files and disposes cleanly", async () => {
    const handle = wirePetFileDrop({
      subscribeFileDrop,
      client: { takeDropped, grantDropped },
      input: surfaces,
      presetId: () => "preset-c",
    });
    await flush();

    expect(await handle.activateBeforeSend([])).toEqual([]);
    expect(grantDropped).not.toHaveBeenCalled();

    expect(await handle.activateBeforeSend([NOTES, REPORT_DIR])).toEqual([
      { kind: "file", path: NOTES_PATH },
      { kind: "folder", path: REPORT_DIR_PATH },
    ]);
    expect(grantDropped).toHaveBeenCalledWith("preset-c", [NOTES.id, REPORT_DIR.id]);

    handle.dispose();
    expect(unlisten).toHaveBeenCalledTimes(1);
    emitDrop({ type: "enter", paths: [NOTES_PATH] });
    expect(mount.querySelector<HTMLElement>(".yui-drop-cue")?.hidden).toBe(true);
  });
});
