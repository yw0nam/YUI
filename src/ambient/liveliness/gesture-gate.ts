/** Decides whether a co-speech gesture may play at a spoken sentence. */

export interface GestureGateDeps {
  canStartMotion(): boolean;
  reducedMotion(): boolean;
  random(): number;
}

export function createGestureGate(_deps: GestureGateDeps): () => boolean {
  return () => undefined as unknown as boolean;
}
