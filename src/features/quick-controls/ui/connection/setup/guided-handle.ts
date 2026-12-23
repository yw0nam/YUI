/** What the tab calls on the guided part; set while it is mounted. */
export interface GuidedSetupHandle {
  /** The tab was entered or the panel closed: the done line, what is next and the card over a connection end. */
  settle(): void;
}
