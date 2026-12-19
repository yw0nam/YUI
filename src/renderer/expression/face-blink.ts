/** Placeholder face-blink exports; the feat commit implements the owner. */

export interface BlinkExpression {
  expressionName: string;
  overrideBlink: string;
  outputWeight: number;
}

export interface LidWeightInput {
  faceLid: number;
  ambientPulse: number;
  gate: number;
  comp: number;
  overrideSum: number;
}

export function overrideBlinkSum(_expressions: readonly BlinkExpression[]): number {
  return 0;
}

export function lidWeight(_input: LidWeightInput): number {
  return 0;
}

export function createFaceBlink(_deps: unknown): {
  step(): void;
  setAmbient(pulse: number): void;
  reset(): void;
} {
  return { step() {}, setAmbient(_pulse) {}, reset() {} };
}
