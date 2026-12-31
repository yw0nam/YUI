/** Decides whether a co-speech gesture may play at a spoken sentence. */

export interface GestureGateDeps {
  canStartMotion(): boolean;
  reducedMotion(): boolean;
  random(): number;
}

/** TalkingHead's default chance of a hand movement per spoken sentence. */
const GESTURE_CHANCE = 0.5;

export function createGestureGate(deps: GestureGateDeps): () => boolean {
  return () => {
    if (!deps.canStartMotion() || deps.reducedMotion()) return false;
    return deps.random() < GESTURE_CHANCE;
  };
}
