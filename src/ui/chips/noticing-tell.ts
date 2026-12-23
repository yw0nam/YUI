/** What the noticing feature hands the status label for the notebook above her head. */

export interface NoticingTell {
  look: "on" | "paused" | "trouble";
  /** The words its detail reveals. */
  text: string;
  /** What is wrong needs the user, so the label takes the failure edge. */
  danger: boolean;
  /** The fix beside the words. */
  action?: { label: string; onClick: () => void };
  menuOpen: boolean;
  /** Noticing stands in for the screen changes, so the eye steps aside. */
  coversScreen: boolean;
}

export interface NoticingTellSource {
  /** Null while noticing is off. */
  get(): NoticingTell | null;
  subscribe(cb: () => void): () => void;
  /** A press on the notebook. */
  onPress(button: HTMLElement): void;
}
