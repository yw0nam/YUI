/** Opens an https address through the OS opener; other protocols open nothing. */

export async function openHttpsUrl(raw: string): Promise<void> {
  const parsed = new URL(raw);
  if (parsed.protocol !== "https:") return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("plugin:opener|open_url", { url: parsed.toString() });
}
