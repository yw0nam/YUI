/** Exits YUI through the Tauri command; rejects when the IPC cannot complete. */

import { invoke } from "@tauri-apps/api/core";

export async function quitApp(): Promise<void> {
  await invoke("quit_app");
}
