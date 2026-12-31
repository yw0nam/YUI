/**
 * The Rust `import_vrma_files` / `remove_user_vrma` commands: the picked `.vrma` clips into app
 * data, one result per file, and a clip's file back out.
 */

import { loadInvoke } from "./user-asset-import";

/** One picked file's outcome from a multi-file import. */
export interface VrmaImportResult {
  fileName: string;
  /** The clip id the file was stored under; absent when the file was refused. */
  clipId?: string;
  /** Absolute path of the copied file under app-data. */
  destPath?: string;
  error?: "not_vrma" | "too_large" | "import_failed";
}

/** Copy the picked `.vrma` files into app data; the native picker opens here. Empty when dismissed. */
export async function importVrmaFiles(): Promise<VrmaImportResult[]> {
  const invoke = await loadInvoke();
  return invoke<VrmaImportResult[]>("import_vrma_files");
}

/** Delete a clip's file from app-data. Idempotent on the native side. */
export async function removeUserVrma(clipId: string): Promise<void> {
  const invoke = await loadInvoke();
  await invoke("remove_user_vrma", { clipId });
}
