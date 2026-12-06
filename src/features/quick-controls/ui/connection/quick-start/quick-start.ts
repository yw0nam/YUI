/** Quick start: the free Gemini path's state, a pasted key confirmed by a model-list read and checked again once stored. */

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import type { ChatKeySettingsStore } from "../../../../../settings/backend/api-key-settings";
import { GEMINI_PRESET } from "../../../../../settings/backend/chat-provider-presets";
import type {
  createEndpointsSettings,
  EndpointOverrides,
} from "../../../../../settings/backend/endpoints-settings";
import type { createProactiveSettings } from "../../../../../settings/cues/proactive-settings";
import type { createScheduleSettings } from "../../../../../settings/cues/schedule-settings";
import { usePasteKey } from "../../sections/key-entry/paste-key-row";
import { createModelRead } from "../chat/model-read";
import { freeKeyConnected, readChat } from "../setup/chat-reading";
import { writeGeminiKey } from "./gemini-connect";
import {
  INITIAL_KEY_STATE,
  type KeyState,
  keyChecked,
  keyView,
  keyWritten,
  openKey,
} from "./key-state";
import { createStoredKeyCheck, isRefused } from "./stored-key-check";

export interface QuickStartDeps {
  endpointsSettings: Pick<ReturnType<typeof createEndpointsSettings>, "get" | "set" | "subscribe">;
  chatKeySettings: Pick<ChatKeySettingsStore, "get" | "setApiKey" | "subscribe">;
  proactiveSettings: Pick<
    ReturnType<typeof createProactiveSettings>,
    "get" | "setEnabled" | "subscribe"
  >;
  scheduleSettings: Pick<
    ReturnType<typeof createScheduleSettings>,
    "get" | "setEnabled" | "subscribe"
  >;
  /** The bundled config's endpoints, the fallback for an unset chat URL. */
  getEndpointDefaults?: () => EndpointOverrides | undefined;
  getFetch: () => Promise<typeof globalThis.fetch | undefined>;
  /** The key is confirmed and written: the first connect. */
  onConnected: () => void;
}

/** Reads the stores on every call; `onWritten` hears each confirmed key, a replacement or the first connect. */
export function useQuickStart(deps: QuickStartDeps & { onWritten: (replaced: boolean) => void }) {
  const paste = usePasteKey();
  const [keyState, setKeyState] = useState<KeyState>(INITIAL_KEY_STATE);
  const [reading, setReading] = useState(false);

  const [quick] = useState(() => {
    const { typedKey, showError, requestFocus } = paste;
    const isConnected = (): boolean => freeKeyConnected(readChat(deps));

    const read = createModelRead({
      getApiKey: async () => typedKey(),
      getFetch: deps.getFetch,
      onPhase: (phase) =>
        flushSync(() => {
          setReading(phase.phase === "reading");
          if (phase.phase !== "done") return;
          const { result } = phase;
          if (result.kind === "ok") {
            const wasConnected = isConnected();
            writeGeminiKey(deps, typedKey(), wasConnected);
            if (paste.inputRef.current) paste.inputRef.current.value = "";
            setKeyState(keyWritten(wasConnected));
            deps.onWritten(wasConnected);
          } else if (isRefused(result)) {
            showError("start.refused", true);
          } else {
            showError("start.failed");
          }
        }),
    });

    const check = createStoredKeyCheck({
      getStoredKey: () => deps.chatKeySettings.get().apiKey,
      getFetch: deps.getFetch,
      onVerdict: (ok) =>
        flushSync(() => {
          setKeyState((state) => keyChecked(state, ok));
          if (!ok) requestFocus();
        }),
    });

    /** Once connected, checks the stored key. */
    function entered(): void {
      if (isConnected()) check.run();
    }

    return {
      read,
      check,
      entered,
      /** Opens the key field in the connected state, checks the stored key, and focuses the field. */
      focusKey(): void {
        if (isConnected()) {
          setKeyState(openKey);
          entered();
        }
        requestFocus();
      },
      /** Change: opens the key field in the connected state. */
      change(): void {
        setKeyState(openKey);
        requestFocus();
      },
      connect(): void {
        paste.clearError();
        if (typedKey() === "") showError("start.need_key");
        else read.start(GEMINI_PRESET.url);
      },
    };
  });

  useEffect(
    () => () => {
      quick.check.dispose();
      quick.read.dispose();
    },
    [quick],
  );

  const chat = readChat(deps);
  const on = freeKeyConnected(chat);
  if (!on && keyState !== INITIAL_KEY_STATE) setKeyState(INITIAL_KEY_STATE);
  return {
    entered: quick.entered,
    focusKey: quick.focusKey,
    change: quick.change,
    connect: quick.connect,
    paste,
    reading,
    url: chat.url,
    on,
    view: keyView(on ? keyState : INITIAL_KEY_STATE, on),
  };
}

export type QuickStart = ReturnType<typeof useQuickStart>;
