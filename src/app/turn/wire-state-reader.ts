/** Wires this window's one StateSnapshot reader over its stores, Tauri reads and late-bound stage owners. */
import { invoke } from "@tauri-apps/api/core";
import type {
  AwayKind,
  BodyState,
  ClientContext,
  FrontmostState,
  Holding,
  Mouth,
  OutputState,
  Place,
  StateReader,
} from "../../contract";
import { createStateReader, type StateReaderPorts } from "../../dispatcher/backend/state-snapshot";
import type { ThreadsClient } from "../../io/threads/threads-client";
import { threadsWaitingProvider } from "../../io/threads/threads-waiting";
import type { ReadFootprint } from "../../io/window/geometry/footprint";
import { readAvatarPosition } from "../../io/window/geometry/screen-geometry";
import { listScreenMonitors, screenWindow } from "../../io/window/geometry/tauri-frame-window";
import {
  type BubbleDisplay,
  bubbleOutputOf,
} from "../../settings/appearance/bubble-display-settings";
import type { ActiveMood } from "../../settings/mood/mood-store";
import type { DecisionHealth } from "../../settings/noticing/decision-health-settings";
import type { NoticingSettings } from "../../settings/noticing/noticing-settings";
import type { PresetEntry } from "../../settings/preset/active-preset";
import type { RestState } from "../../settings/rest/rest-choices";
import type { TogetherReading } from "../../settings/together/together-store";

/** The reader plus the setters for owners the bootstrap builds after the reader. */
export interface StateReaderWiring {
  reader: StateReader;
  bindBody(get: () => BodyState): void;
  bindVoice(get: () => OutputState["voice"]): void;
  bindPlace(get: () => Place): void;
  bindMoving(get: () => boolean): void;
  bindWaiting(get: () => number): void;
  bindDoze(get: StateReaderPorts["doze"]): void;
  bindWindowPush(get: NonNullable<StateReaderPorts["windowPush"]>): void;
}

export function wireStateReader(deps: {
  frontmost(): FrontmostState | undefined;
  rest(): RestState | null;
  mood(nowMs: number): ActiveMood | null;
  relations(): NonNullable<ClientContext["relations"]>;
  together(nowMs: number): TogetherReading | null;
  lastTogether(): number | null;
  presets(): Pick<PresetEntry, "id" | "name">[];
  openIds(): string[];
  selfId(): string;
  bubbleMode(): BubbleDisplay;
  holding(): Holding;
  mouth(): Mouth;
  away(): AwayKind;
  vrm(): { id: string; label: string } | null;
  threads: Pick<ThreadsClient, "threads"> | null;
  footprint: ReadFootprint;
  floorTolerancePx(): number;
  noticing(): NoticingSettings;
  decisionHealth(): DecisionHealth;
  /** Whether this app's window names are left out of the state now. */
  hiddenApp?: (app?: string) => boolean;
}): StateReaderWiring {
  let body: () => BodyState = () => ({ posture: { state: "standing" }, since: Date.now() });
  let voice: () => OutputState["voice"] = () => "off";
  let place: () => Place = () => "desktop";
  let moving: () => boolean = () => false;
  let waiting: () => number = () => 0;
  let doze: StateReaderPorts["doze"] = () => null;
  let windowPush: NonNullable<StateReaderPorts["windowPush"]> = () => null;

  const ports: StateReaderPorts = {
    body: () => body(),
    place: () => place(),
    holding: deps.holding,
    mouth: deps.mouth,
    away: deps.away,
    doze: () => doze(),
    windowPush: () => windowPush(),
    output: () => ({ voice: voice(), bubble: bubbleOutputOf(deps.bubbleMode()) }),
    frontmost: deps.frontmost,
    rest: deps.rest,
    waiting: () => waiting(),
    mood: deps.mood,
    relations: deps.relations,
    together: deps.together,
    lastTogether: deps.lastTogether,
    presets: deps.presets,
    openIds: deps.openIds,
    selfId: deps.selfId,
    vrm: deps.vrm,
    position: () =>
      readAvatarPosition({
        getWindow: screenWindow,
        footprint: deps.footprint,
        listMonitors: listScreenMonitors,
        floorTolerancePx: deps.floorTolerancePx,
      }),
    moving: () => moving(),
    startedAt: () => invoke<number>("app_started_at"),
    screenRecording: () => invoke<string>("screen_recording_permission"),
    threadsWaiting: threadsWaitingProvider(deps.threads),
    noticing: deps.noticing,
    decisionHealth: deps.decisionHealth,
    hiddenApp: deps.hiddenApp,
  };

  return {
    reader: createStateReader(ports),
    bindBody(get) {
      body = get;
    },
    bindVoice(get) {
      voice = get;
    },
    bindPlace(get) {
      place = get;
    },
    bindMoving(get) {
      moving = get;
    },
    bindWaiting(get) {
      waiting = get;
    },
    bindDoze(get) {
      doze = get;
    },
    bindWindowPush(get) {
      windowPush = get;
    },
  };
}
