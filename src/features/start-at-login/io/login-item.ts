/** What the system reports about starting YUI at login. */
export type LoginItemState = "on" | "off" | "blocked" | "unsupported" | "unavailable";

export interface LoginItem {
  read(): Promise<LoginItemState>;
  /** Resolves with the state the system then reports; rejects when it refuses the change. */
  set(on: boolean): Promise<LoginItemState>;
  /** Opens the system's own login item settings. */
  openSettings(): void;
}
