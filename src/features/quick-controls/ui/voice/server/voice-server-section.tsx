/**
 * The Voice server section, on top of the Voice page: not set (the voice step), or set (the
 * server's name with Change over its server line), and "Set it by hand" with the TTS fields.
 * The page reaches it through `handle`: commit the drafts, enter it.
 */

import { type Ref, useImperativeHandle, useRef, useState } from "react";
import { TTS_PROVIDERS } from "../../../../../config/tts-provider";
import type { EndpointsConfig } from "../../../../../contract";
import { isChatConfigured } from "../../../../../dispatcher/backend/backend-caller";
import type { ServerCheck } from "../../../../../io/chat/models/server-check";
import { TTS_ADAPTERS } from "../../../../../io/voice/tts-providers/tts-adapters";
import type { createSpeakerSelection } from "../../../../../io/voice/voices/speaker-selection";
import type { Logger } from "../../../../../logger";
import type { ApiKeySettingsStore } from "../../../../../settings/backend/api-key-settings";
import {
  type createEndpointsSettings,
  ENDPOINT_FIELD_SPECS,
  type EndpointOverrides,
} from "../../../../../settings/backend/endpoints-settings";
import type { FlagSettingsStore } from "../../../../../settings/persisted-store";
import { Disclosure } from "../../../../../ui/controls/disclosure";
import { t } from "../../../../../ui/i18n";
import { useFieldForm } from "../../sections/endpoint-fields/endpoint-form";
import type { KeyRowCommit } from "../../sections/key-row/key-row";
import { hostOf } from "../../sections/server-line/host";
import { ServerLine, type ServerLineRun } from "../../sections/server-line/server-line";
import { TtsSection } from "./tts-section";
import { VoiceStep } from "./voice-step";
import "./voice-server-section.css";

export interface VoiceServerDeps {
  endpointsSettings: ReturnType<typeof createEndpointsSettings>;
  /** TTS API key overrides store. Value is secret — no logging. */
  ttsKeySettings: ApiKeySettingsStore;
  /** TTS on/off; absent keeps the voice step out. */
  ttsSettings?: FlagSettingsStore;
  speakerSelection: Pick<
    ReturnType<typeof createSpeakerSelection>,
    "list" | "addUserOption" | "pin"
  >;
  /** The bundled config's endpoints: the placeholders, and the fallback for an unset TTS URL. */
  getEndpointDefaults?: () => EndpointOverrides | undefined;
  /** The Fish voice per app language, from the bundled config; undefined hides the voice step. */
  getDefaultVoices?: () => NonNullable<EndpointsConfig["tts_default_voices"]> | undefined;
  /** The window's effective endpoints: the server line's host, and whether a chat server is set. */
  getEndpoints?: () => EndpointsConfig | null;
  /** Asks the TTS server whether it answers; absent keeps the server line hidden. */
  checkTtsServer?: () => Promise<ServerCheck | null>;
  getFetch?: () => Promise<typeof globalThis.fetch | undefined>;
  isOpen: () => boolean;
  /** Selects the Connection page. */
  openConnection: () => void;
  log: Logger;
}

/** What the page calls on the section; set while it is mounted. */
export interface VoiceServerHandle {
  /** Lands the TTS key draft, then the dirty TTS fields. */
  commit(): void;
  /** The page was entered: the server line runs. */
  entered(): void;
}

export function VoiceServerSection({
  handle,
  ...deps
}: VoiceServerDeps & { handle: Ref<VoiceServerHandle> }) {
  const { endpointsSettings, getEndpoints, log } = deps;
  const ttsKey = useRef<KeyRowCommit>(null);
  const line = useRef<ServerLineRun>(null);
  const form = useFieldForm({
    store: endpointsSettings,
    fields: ENDPOINT_FIELD_SPECS,
    keyStores: { tts: deps.ttsKeySettings },
    log,
  });
  // The default voice's name once Turn on voice succeeded in this window, while its address stays.
  const [turnedOn, setTurnedOn] = useState<string | null>(null);
  const hand = useRef<HTMLDetailsElement>(null);

  useImperativeHandle(
    handle,
    () => ({
      commit() {
        ttsKey.current?.();
        form.commitDirty();
      },
      entered: () => line.current?.(),
    }),
    [form],
  );

  const defaults = deps.getEndpointDefaults?.();
  const stored = endpointsSettings.current();
  const url = stored.tts_base_url || defaults?.tts_base_url || "";
  const set = url !== "";
  if (turnedOn !== null && url !== TTS_ADAPTERS.fish.defaultUrl) setTurnedOn(null);
  const provider = stored.tts_provider || defaults?.tts_provider;
  const known = TTS_PROVIDERS.find((p) => p === provider);
  const name = known ? TTS_ADAPTERS[known].displayName : hostOf(url);
  const endpoints = getEndpoints?.();
  const noBrain = endpoints != null && !isChatConfigured(endpoints);

  return (
    <div className="yui-sec yui-voice-server">
      <div className="yui-sec__head">
        <h2 className="yui-sec__title">{t("start.voice_server_title")}</h2>
      </div>
      <p className="yui-sec__note" hidden={set}>
        {t("start.voice_server_note")}
      </p>
      {deps.ttsSettings ? (
        <VoiceStep
          endpointsSettings={endpointsSettings}
          ttsKeySettings={deps.ttsKeySettings}
          ttsSettings={deps.ttsSettings}
          speakerSelection={deps.speakerSelection}
          getDefaultVoices={deps.getDefaultVoices ?? (() => undefined)}
          getFetch={async () => deps.getFetch?.()}
          onTurnedOn={setTurnedOn}
          hidden={set}
        />
      ) : null}
      <div className="yui-voice-server__set" hidden={!set}>
        <div className="yui-group">
          <div className="yui-row">
            <div className="yui-row__main">
              <span className="yui-row__label">{name}</span>
            </div>
            <button
              className="yui-link-btn yui-help-btn yui-voice-server__change"
              type="button"
              onClick={() => {
                if (hand.current) hand.current.open = true;
              }}
            >
              {t("start.agent_change")}
            </button>
          </div>
          {/* Mounted while not set too, so a server typed by hand checks at once; the voice-is-on line takes its place. */}
          {turnedOn === null && deps.checkTtsServer && getEndpoints ? (
            <ServerLine
              check={deps.checkTtsServer}
              host={() => hostOf(getEndpoints()?.tts_base_url ?? "")}
              watch={() =>
                `${getEndpoints()?.tts_base_url ?? ""}\u0000${getEndpoints()?.tts_provider ?? ""}`
              }
              subscribe={endpointsSettings.subscribe}
              subscribeKey={deps.ttsKeySettings.subscribe}
              isOpen={deps.isOpen}
              run={line}
              refusedAction={{
                label: t("input.action_change_key"),
                run: () => {
                  if (hand.current) hand.current.open = true;
                  hand.current?.querySelector<HTMLInputElement>("#yui-ttskey-input")?.focus();
                },
              }}
            />
          ) : null}
        </div>
        <p className="yui-voice-server__is-on" role="status" hidden={turnedOn === null}>
          {turnedOn === null ? "" : t("start.voice_is_on", { name: turnedOn })}
        </p>
        <p className="yui-sec__note yui-voice-server__brain" hidden={turnedOn === null || !noBrain}>
          {t("start.voice_wait_brain")}{" "}
          <button className="yui-link-btn" type="button" onClick={deps.openConnection}>
            {t("tabs.conn")}
          </button>
        </p>
      </div>
      <Disclosure label={t("start.by_hand")} ref={hand}>
        <div className="yui-tab-stack">
          <TtsSection
            endpointsSettings={endpointsSettings}
            ttsKeySettings={deps.ttsKeySettings}
            form={form}
            defaults={defaults}
            keyCommit={ttsKey}
            log={log}
          />
        </div>
      </Disclosure>
    </div>
  );
}
