/** Rest's choices, one vocabulary for the Character menu, the bridge, the tray and the pace.rest row. */

export const REST_CHOICES = [
  "hour",
  "tonight",
  "morning",
  "until_off",
  "focus_25",
  "focus_50",
] as const;
export type RestChoice = (typeof REST_CHOICES)[number];
export type FocusChoice = Extract<RestChoice, `focus_${string}`>;

export const isRestChoice = (v: unknown): v is RestChoice =>
  (REST_CHOICES as readonly unknown[]).includes(v);

/** What holds her own turns now: a Rest or Focus the user started, or an active-hours quiet span. */
export interface RestState {
  kind: "rest" | "focus" | "quiet";
  choice?: RestChoice;
  startedAt?: number;
  endsAt?: number;
  /** The user turned her voice off for this Focus. */
  voiceOff?: true;
}

export const isFocusChoice = (choice: RestChoice): choice is FocusChoice =>
  choice.startsWith("focus");

/** A Rest or Focus the user started is running; an off span holds her too but is not one. */
export const isRunning = (state: RestState | null | undefined): state is RestState =>
  state?.kind === "rest" || state?.kind === "focus";
