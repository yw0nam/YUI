/** The stage's foot: the window's own character's name, window state, and active Mood with its reason popover. */

import { Popover } from "@base-ui/react/popover";
import { useEffect, useRef, useState } from "react";
import type { PersonaConfig } from "../../../../config/validators/persona/types";
import type { createAgentSettings } from "../../../../settings/backend/agent-settings";
import type { ActiveMood } from "../../../../settings/mood/mood-store";
import { presetEntryFor, presetIdForWindow } from "../../../../settings/preset/active-preset";
import { isPresetOpen, type PetWindows } from "../../../../settings/preset/pet-windows";
import type { PresetRegistry } from "../../../../settings/preset/preset-registry";
import { subscribe as subscribeLocale, t } from "../../../../ui/i18n";
import { presetDisplayName } from "../../../../ui/preset-display-name";
import { useNotify } from "../../../../ui/use-snapshot/use-notify";
import { characterMeta } from "../preset/character-meta";

type Subscribe = (cb: () => void) => () => void;

export interface MoodReader {
  read(nowMs: number): ActiveMood | null;
  subscribe: Subscribe;
}

/** Storage events and focus: another window may have written her card or preset name. */
const onWindowCue: Subscribe = (cb) => {
  window.addEventListener("storage", cb);
  window.addEventListener("focus", cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener("focus", cb);
  };
};

export interface StageFootProps {
  presetRegistry: Pick<PresetRegistry, "get" | "subscribe">;
  petWindows: Pick<PetWindows, "get" | "subscribe">;
  /** The bound preset; null in main's settings window. */
  boundId: string | null;
  agentSettings?: Pick<ReturnType<typeof createAgentSettings>, "current" | "subscribe">;
  getPersona?: () => PersonaConfig | undefined;
  /** Another window's settings change. */
  onSettingsChanged: Subscribe;
  /** The active Mood reader for the character this foot names. */
  mood?: MoodReader;
}

export function StageFoot({
  presetRegistry,
  petWindows,
  boundId,
  agentSettings,
  getPersona,
  onSettingsChanged,
  mood,
}: StageFootProps) {
  useNotify(presetRegistry.subscribe);
  useNotify(petWindows.subscribe);
  useNotify(subscribeLocale);
  useNotify(agentSettings?.subscribe);
  useNotify(onSettingsChanged);
  useNotify(onWindowCue);
  useNotify(mood?.subscribe);
  const [, setFloorTick] = useState(0);
  const footRef = useRef<HTMLDivElement>(null);

  const now = Date.now();
  const activeMood = mood?.read(now) ?? null;
  const floorAt = activeMood?.floor_at;
  // One timeout re-renders the Mood away when read-time decay crosses the floor; re-arms if it fires early.
  useEffect(() => {
    if (floorAt === undefined) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = (): void => {
      const remaining = floorAt - Date.now();
      timer = setTimeout(
        () => {
          if (Date.now() < floorAt) {
            arm();
            return;
          }
          setFloorTick((n) => n + 1);
        },
        // setTimeout holds at most 2^31 - 1 ms; a longer wait arms again when it fires.
        Math.min(2 ** 31 - 1, Math.max(0, remaining)),
      );
    };
    arm();
    return () => {
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [floorAt]);

  const state = presetRegistry.get();
  const entry = presetEntryFor(state, boundId);
  const open = petWindows.get();
  const { line } = characterMeta({
    id: entry.id,
    main: state.active,
    isOpen: (id) => isPresetOpen(open, id),
  });
  const ownCard =
    agentSettings && entry.id === presetIdForWindow() ? agentSettings.current().card : undefined;
  const name = presetDisplayName(entry, { card: ownCard, persona: getPersona?.() });
  const moodLabel = activeMood ? t(`mood.label.${activeMood.emotion_id}.${activeMood.band}`) : null;
  const reason = activeMood?.reason.trim() ?? "";

  return (
    <div ref={footRef} className="yui-settings-stage__foot">
      <div className="yui-settings-stage__row1">
        <span className="yui-settings-stage__name">{name}</span>
        <span className="yui-settings-stage__meta">{line}</span>
      </div>
      {activeMood && moodLabel ? (
        reason ? (
          <Popover.Root>
            <Popover.Trigger
              className="yui-settings-stage__mood yui-settings-stage__mood--btn"
              aria-label={`${moodLabel}, ${reason}`}
            >
              <span className="yui-settings-stage__mood-label">{moodLabel}</span>
              <span className="yui-settings-stage__mood-sep" aria-hidden="true">
                ·
              </span>
              <span className="yui-settings-stage__mood-reason">{reason}</span>
            </Popover.Trigger>
            {/* Portaled outside the overflow-hidden stage column and anchored to the foot so it clears the docked pet window. */}
            <Popover.Portal>
              <Popover.Positioner
                className="yui-settings-stage__mood-pos"
                anchor={footRef}
                side="right"
                align="end"
                sideOffset={8}
                collisionPadding={8}
                collisionAvoidance={{ side: "none", align: "shift", fallbackAxisSide: "none" }}
              >
                <Popover.Popup className="yui-settings-stage__mood-pop">
                  <Popover.Title className="yui-settings-stage__mood-pop-title">
                    {moodLabel}
                  </Popover.Title>
                  <Popover.Description className="yui-settings-stage__mood-pop-reason">
                    {reason}
                  </Popover.Description>
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
        ) : (
          <span className="yui-settings-stage__mood">
            <span className="yui-settings-stage__mood-label">{moodLabel}</span>
          </span>
        )
      ) : null}
    </div>
  );
}
