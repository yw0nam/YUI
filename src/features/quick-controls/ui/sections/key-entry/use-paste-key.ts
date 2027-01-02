/** Field ref, error state, and deferred focus request for a pasted-key row. */

import { useLayoutEffect, useReducer, useRef, useState } from "react";

/** Why a pasted key was not confirmed; `keyLink` shows the key page link beside it. */
export interface KeyError {
  textKey: string;
  keyLink: boolean;
}

/** The row's field, its error, and a focus request the field takes after the next render. */
export function usePasteKey() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<KeyError | null>(null);
  const [focusRequest, requestFocus] = useReducer((n: number) => n + 1, 0);

  useLayoutEffect(() => {
    if (focusRequest > 0) inputRef.current?.focus();
  }, [focusRequest]);

  return {
    inputRef,
    error,
    requestFocus,
    clearError: () => setError(null),
    showError(textKey: string, keyLink = false): void {
      setError({ textKey, keyLink });
      requestFocus();
    },
    /** The pasted key, trimmed. */
    typedKey: (): string => inputRef.current?.value.trim() ?? "",
  };
}
