/**
 * The voice step: a Fish Audio key page link, the pasted key, and the turn-on pill.
 * One key check confirms the pasted key, and only a confirmed key writes anything — the Fish
 * defaults, the key, TTS on, and the app language's default voice as the active speaker.
 */

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { EndpointsConfig } from "../../../../../contract";
import type { ServerCheck } from "../../../../../io/chat/models/server-check";
import { TTS_ADAPTERS } from "../../../../../io/voice/tts-providers/tts-adapters";
import { checkFishKey } from "../../../../../io/voice/voices/fish-key-check";
import type { createSpeakerSelection } from "../../../../../io/voice/voices/speaker-selection";
import type { ApiKeySettingsStore } from "../../../../../settings/backend/api-key-settings";
import type { createEndpointsSettings } from "../../../../../settings/backend/endpoints-settings";
import type { FlagSettingsStore } from "../../../../../settings/persisted-store";
import { t } from "../../../../../ui/i18n";
import { FISH_KEY_URL } from "../../constants";
import { KeyLink } from "../../sections/key-entry/key-link";
import { PasteKeyRow, usePasteKey } from "../../sections/key-entry/paste-key-row";
import { turnOnVoice } from "./voice-turn-on";
import "./voice-step.css";

type EndpointsSettingsStore = ReturnType<typeof createEndpointsSettings>;
type SpeakerSelectionStore = ReturnType<typeof createSpeakerSelection>;

interface VoiceStepDeps {
  endpointsSettings: Pick<EndpointsSettingsStore, "set">;
  ttsKeySettings: Pick<ApiKeySettingsStore, "setApiKey">;
  ttsSettings: Pick<FlagSettingsStore, "setEnabled">;
  speakerSelection: Pick<SpeakerSelectionStore, "list" | "addUserOption" | "pin">;
  /** The Fish voice per app language, from the bundled config; undefined hides the step. */
  getDefaultVoices: () => NonNullable<EndpointsConfig["tts_default_voices"]> | undefined;
  getFetch: () => Promise<typeof globalThis.fetch | undefined>;
  /** Voice was turned on; receives the default voice's name. */
  onTurnedOn: (name: string) => void;
  /** A voice server is set: the step hides. */
  hidden: boolean;
}

/** The step's two rows; hidden without the bundled default voices. */
export function VoiceStep(deps: VoiceStepDeps) {
  const paste = usePasteKey();
  const [checking, setChecking] = useState(false);
  // A completion after unmount or a newer press writes nothing.
  const seq = useRef(0);
  const disposed = useRef(false);

  useEffect(() => {
    disposed.current = false;
    return () => {
      disposed.current = true;
    };
  }, []);

  function turnOn(key: string): void {
    const name = turnOnVoice(deps, key);
    if (name === null) return;
    if (paste.inputRef.current) paste.inputRef.current.value = "";
    deps.onTurnedOn(name);
  }

  async function press(key: string): Promise<void> {
    const mySeq = ++seq.current;
    setChecking(true);
    let result: ServerCheck;
    try {
      const fetchImpl = await deps.getFetch();
      if (disposed.current || mySeq !== seq.current) return;
      result = await checkFishKey({ baseUrl: TTS_ADAPTERS.fish.defaultUrl, key, fetch: fetchImpl });
    } catch {
      result = { kind: "unreachable" };
    }
    if (disposed.current || mySeq !== seq.current) return;
    flushSync(() => {
      setChecking(false);
      if (result.kind === "refused") paste.showError("start.voice_refused", true);
      else if (result.kind !== "ok") paste.showError("start.voice_failed", false);
      else turnOn(key);
    });
  }

  function handleTurn(): void {
    paste.clearError();
    const key = paste.typedKey();
    if (key === "") paste.showError("start.need_key", false);
    else void press(key);
  }

  return (
    <div
      className="yui-group yui-voice-step__form"
      hidden={deps.hidden || !deps.getDefaultVoices()}
    >
      <div className="yui-row">
        <div className="yui-row__main">
          <span className="yui-row__label">{t("start.voice_make_label")}</span>
          <span className="yui-row__sub">{t("start.voice_make_sub")}</span>
        </div>
        <KeyLink
          url={FISH_KEY_URL}
          labelKey="start.voice_make_link"
          className="yui-start__key-link"
        />
      </div>
      <PasteKeyRow
        id="yui-start-voice-key"
        labelKey="start.voice_paste_label"
        actionKey="start.voice_on"
        checkingKey="start.voice_checking"
        keyUrl={FISH_KEY_URL}
        classes={{
          row: "yui-voice-step__paste",
          action: "yui-voice-step__turn",
          checking: "yui-check__checking",
          error: "yui-check__err yui-voice-step__err",
          reopen: "yui-voice-step__reopen",
        }}
        inputRef={paste.inputRef}
        busy={checking}
        error={paste.error}
        onAction={handleTurn}
      />
    </div>
  );
}
