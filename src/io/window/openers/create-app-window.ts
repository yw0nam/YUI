/** Creates an app window through the shell command that checks the caller's label policy. */
// concept-owner: window-create
import type { WebviewWindow } from "@tauri-apps/api/webviewWindow";

export async function createAppWindow(
  label: string,
  options: ConstructorParameters<typeof WebviewWindow>[1],
): Promise<WebviewWindow> {
  const [{ invoke }, { WebviewWindow }] = await Promise.all([
    import("@tauri-apps/api/core"),
    import("@tauri-apps/api/webviewWindow"),
  ]);
  await invoke("create_app_window", { options: { ...options, label } });
  const win = await WebviewWindow.getByLabel(label);
  if (!win) throw new Error(`window was not created: ${label}`);
  return win;
}
