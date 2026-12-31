/** The causes a mic failure reports as the voice state's detail; the surfaces label each one. */
const MIC_ERROR_CODES = ["mic_denied", "no_mic", "mic_unavailable"] as const;

export type MicErrorCode = (typeof MIC_ERROR_CODES)[number];

export function isMicErrorCode(detail: string): detail is MicErrorCode {
  return (MIC_ERROR_CODES as readonly string[]).includes(detail);
}

const MIC_ERROR_BY_NAME: Record<string, MicErrorCode> = {
  NotAllowedError: "mic_denied",
  SecurityError: "mic_denied",
  NotFoundError: "no_mic",
  DevicesNotFoundError: "no_mic",
  NotReadableError: "mic_unavailable",
};

/** Map a start() failure to a stable mic cause code, or undefined when it is not a mic cause. */
export function micErrorCode(err: unknown): MicErrorCode | undefined {
  return err instanceof DOMException ? MIC_ERROR_BY_NAME[err.name] : undefined;
}

/** Map a start() failure to a stable cause code, or to its message when it is not a mic cause. */
export function describeStartError(err: unknown): string {
  const code = micErrorCode(err);
  if (code) return code;
  const message = err instanceof Error ? err.message : "";
  return message ? `Voice init failed: ${message}` : "Voice init failed";
}
