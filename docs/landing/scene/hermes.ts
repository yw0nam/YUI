export interface HermesState {
  /** The part of the request that is typed. */
  typed: string;
  sent: boolean;
  /** Seconds of each finished row, in order; at most four. */
  done: readonly number[];
  /** Seconds the next row has run; null before sending and after the last. */
  running: number | null;
  /** All rows are done and the answer stands. */
  answered: boolean;
  /** The download stopped: the failure answer stands and Try again waits. */
  failed: boolean;
}

export interface HermesDeps {
  /** Settles when Try again is pressed. */
  retry(): Promise<void>;
  reducedMotion?: () => boolean;
}

export interface Hermes {
  ask(): Promise<void>;
  progress(share: number): void;
  answered(): Promise<void>;
  failed(): Promise<void>;
}

export function createHermes(
  draw: (state: HermesState) => void,
  deps: HermesDeps,
): Hermes {
  void draw;
  void deps;
  return {
    async ask() {},
    progress() {},
    async answered() {},
    async failed() {},
  };
}
