/**
 * The voice server row in Advanced: its name at rest, and "connected" once it answered, and its provider,
 * URL, model, key, reset and server line when opened. The tab reaches it through `handle`.
 */

import { type Ref, useImperativeHandle, useRef, useSyncExternalStore } from "react";
import { TTS_PROVIDERS } from "../../../../../config/tts-provider";
import type { EndpointsConfig } from "../../../../../contract";
import type { ServerCheck } from "../../../../../io/http/server-check";
import { TTS_ADAPTERS } from "../../../../../io/voice/tts-providers/tts-adapters";
import type { createSpeakerSelection } from "../../../../../io/voice/voices/speaker-selection";
import type { Logger } from "../../../../../logger";
import type { ApiKeySettingsStore } from "../../../../../settings/backend/api-key-settings";
import {
  type createEndpointsSettings,
  ENDPOINT_FIELD_SPECS,
  type EndpointOverrides,
} from "../../../../../settings/backend/endpoints-settings";
import type { VoiceOutput } from "../../../../../settings/voice/output/voice-output";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../../ui/i18n";
import { useFieldForm } from "../../sections/endpoint-fields/use-field-form";
import type { KeyRowCommit } from "../../sections/key-row/key-row";
import { hostOf } from "../../sections/server-line/host";
import {
  type ServerAnswer,
  ServerLine,
  type ServerLineRun,
} from "../../sections/server-line/server-line";
import { openAndFocus } from "../../tabs/open-and-focus";
import { TtsFields } from "./tts-fields";
import "./voice-server-section.css";

export interface VoiceServerDeps {
  endpointsSettings: ReturnType<typeof createEndpointsSettings>;
  /** TTS API key overrides store. Value is secret — no logging. */
  ttsKeySettings: ApiKeySettingsStore;
  /** Whether her voice is on; absent keeps the voice step out. */
  voiceOutput?: VoiceOutput;
  speakerSelection: Pick<
    ReturnType<typeof createSpeakerSelection>,
    "list" | "addUserOption" | "pin"
  >;
  /** The bundled config's endpoints: the fallback name and the voice step's default voices. */
  getEndpointDefaults?: () => EndpointOverrides | undefined;
  /** The Fish voice per app language, from the bundled config; undefined hides the voice step. */
  getDefaultVoices?: () => NonNullable<EndpointsConfig["tts_default_voices"]> | undefined;
  /** The window's effective endpoints: the server line's host, and whether a chat server is set. */
  getEndpoints?: () => EndpointsConfig | null;
  /** Asks the TTS server whether it answers; absent keeps the server line hidden. */
  checkTtsServer?: () => Promise<ServerCheck | null>;
  getFetch?: () => Promise<typeof globalThis.fetch | undefined>;
  /** Selects the Connection tab. */
  openConnection: () => void;
  log: Logger;
}

/** What the tab calls on the row; set while it is mounted. */
export interface VoiceServerHandle {
  /** Lands the TTS key draft, then the dirty TTS fields. */
  commit(): void;
  /** The tab was entered: the server line runs. */
  entered(): void;
}

interface VoiceServerRowProps {
  deps: VoiceServerDeps;
  handle: Ref<VoiceServerHandle>;
  /** The default voice named after turning voice on in this window; hides the server line meanwhile. */
  turnedOn: string | null;
  answer: ServerAnswer;
  onAnswer: (answer: ServerAnswer) => void;
}

export function VoiceServerRow({ deps, handle, turnedOn, answer, onAnswer }: VoiceServerRowProps) {
  const { endpointsSettings, getEndpoints, log } = deps;
  const keyCommit = useRef<KeyRowCommit>(null);
  const line = useRef<ServerLineRun>(null);
  const hand = useRef<HTMLDetailsElement>(null);
  const form = useFieldForm({
    store: endpointsSettings,
    fields: ENDPOINT_FIELD_SPECS,
    keyStores: { tts: deps.ttsKeySettings },
    log,
  });
  const stored = useSyncExternalStore(
    endpointsSettings.subscribe,
    () =>
      `${endpointsSettings.current().tts_provider}\u0000${endpointsSettings.current().tts_base_url}`,
  );
  const [storedProvider, storedUrl] = stored.split("\u0000");

  useImperativeHandle(
    handle,
    () => ({
      commit() {
        keyCommit.current?.();
        form.commitDirty();
      },
      entered: () => line.current?.(),
    }),
    [form],
  );

  const defaults = deps.getEndpointDefaults?.();
  const url = storedUrl || defaults?.tts_base_url || "";
  const set = url !== "";
  const provider = storedProvider || defaults?.tts_provider;
  const known = TTS_PROVIDERS.find((p) => p === provider);
  const name = known ? TTS_ADAPTERS[known].displayName : hostOf(url);
  const answered = answer.state === "ok";
  const connected = answered ? `${name} ${t("voice_server.connected")}` : name;
  const value = set ? connected : t("voice.no_server");
  const hideLine = turnedOn !== null && url === TTS_ADAPTERS.fish.defaultUrl;

  return (
    <DisclosureRow
      className="yui-voice-server"
      ref={hand}
      label={t("start.voice_server_title")}
      value={value}
    >
      <TtsFields
        endpointsSettings={endpointsSettings}
        ttsKeySettings={deps.ttsKeySettings}
        form={form}
        defaults={defaults}
        keyCommit={keyCommit}
        log={log}
      />
      {!hideLine && deps.checkTtsServer && getEndpoints ? (
        <ServerLine
          check={deps.checkTtsServer}
          host={() => hostOf(getEndpoints()?.tts_base_url ?? "")}
          watch={() =>
            `${getEndpoints()?.tts_base_url ?? ""}\u0000${getEndpoints()?.tts_provider ?? ""}`
          }
          subscribe={endpointsSettings.subscribe}
          subscribeKey={deps.ttsKeySettings.subscribe}
          run={line}
          onAnswer={onAnswer}
          refusedAction={{
            label: t("input.action_change_key"),
            run: () => {
              openAndFocus(hand.current?.querySelector("#yui-ttskey-input"));
            },
          }}
        />
      ) : null}
    </DisclosureRow>
  );
}
