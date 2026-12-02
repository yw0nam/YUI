/** Where a card shows its title and its time left: the Ask window's head, outside the card. */
export interface CardHead {
  title: HTMLElement;
  /** Holds the countdown; a card without a deadline hides it. */
  time: HTMLElement;
}
