/** What a popover on the text input's leading button gets from the window's surfaces. */

export interface PopoverHost {
  /** The popover is appended here, above the input's row. */
  readonly form: HTMLFormElement;
  readonly button: HTMLButtonElement;
  focusField(): void;
  /** Whether a turn runs; the button is disabled meanwhile. */
  isBusy(): boolean;
  onBusyChange(cb: (busy: boolean) => void): () => void;
  /** Calls back when typing `/` opens the command list. */
  onCommandListOpen(cb: () => void): () => void;
  closeCommandList(): void;
  /** Calls back when the input closes, so the popover closes with it. */
  onInputClose(cb: () => void): () => void;
  /** While the popover is open, the speech bubble steps aside as it does for the command list. */
  setOpen(open: boolean): void;
}
