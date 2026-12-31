/**
 * The unified chat window: the cast row, one dialogue box that shows one character's line at a
 * time, and the composer with one-at-a-time routing. Firing ≠ judgment: the presets' backends
 * decide whether and what to say; the view renders what their windows stream.
 */

import "./unified-window.css";
import type { AttachedThread, SkillCall } from "../../../contract";
import type {
  SpeechStream,
  SpeechStreamControl,
  UserTurnDone,
  UserTurnRouted,
} from "../../../io/bridge/settings-bridge";
import type { SkillCommand } from "../../../io/mcp-host/skill-commands";
import { createLogger } from "../../../logger";
import type { PresetEntry } from "../../../settings/preset/active-preset";
import { subscribe as subscribeLocale, t } from "../../../ui/i18n";
import { createSurfaces } from "../../../ui/surfaces/surfaces";
import { backlogLines, recipientName, shownQuote, youTo } from "./backlog-lines";
import { createCastChips } from "./cast-chips";
import { createCastState } from "./cast-state";
import { createUnifiedCommands } from "./commands/unified-commands";
import { createComposer } from "./composer";
import { createComposingFanout } from "./composing-fanout";
import { createLaneQueue } from "./lane-queue";
import { mergeTranscripts, type PendingSend, type Transcript } from "./merge";
import { createSequence, SEND_TIMEOUT_MS } from "./sequence";
import {
  buildSend,
  EVERYONE,
  fallbackTarget,
  isAllowedRecipient,
  lastSpeakerOf,
  type Mention,
  recipientOf,
} from "./targets";

const log = createLogger("unified-view");

export interface UnifiedView {
  /** The window's column; the window takes its height. */
  readonly el: HTMLElement;
  refresh(): void;
  /** One op a pet window streamed. */
  speechStream(event: SpeechStream): void;
  /** A pet window's user turn for a send id is over. */
  turnDone(done: UserTurnDone): void;
  /** Main's recognized speech: routed like a typed message, or put in the field while any turn runs
   * or a line holds or waits for the box. */
  voiceSegment(text: string): void;
  /** The user started speaking: while any turn runs or a line holds or waits for the box, the stop
   * button's path. */
  speechOnset(): void;
  /** Another window's stop: ends the send under way and the lines, sending no stop of its own. */
  stop(): void;
  onCommandControl(cb: (event: SpeechStreamControl) => void): void;
  onRoute(cb: (event: UserTurnRouted) => void): void;
  /** The stop button: every pet window stops its running turn. */
  onStop(cb: () => void): void;
  /** A click on an error's fix, for the preset whose window showed the error. */
  onInputErrorAction(cb: (preset: string) => void): void;
  /** A Thread chip's ×. */
  onThreadRemove(cb: (thread: AttachedThread) => void): void;
  /** The Skill commands the composer's `/` list offers. */
  setSkills(skills: SkillCommand[]): void;
  dispose(): void;
}

function shuffled(ids: string[]): string[] {
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  }
  return ids;
}

export function createUnifiedView(deps: {
  mount: HTMLElement;
  cast: () => PresetEntry[];
  transcripts: () => Transcript[];
  mainId: () => string;
  now: () => number;
  randomId: () => string;
  /** Takes OS focus, so typing lands in this window's field. */
  focusWindow: () => Promise<void>;
  closeWindow: () => void;
  startDragging: () => void;
}): UnifiedView {
  const root = document.createElement("div");
  root.className = "yui-uc";
  deps.mount.append(root);
  const routeCbs: Array<(event: UserTurnRouted) => void> = [];
  const stopCbs: Array<() => void> = [];
  const errorActionCbs: Array<(preset: string) => void> = [];
  let pending: PendingSend[] = [];
  // Main's attached Threads, which every send carries and which hold the recipients to isAllowedRecipient.
  let attached: AttachedThread[] = [];
  const allowed = (mention: Mention): boolean =>
    isAllowedRecipient(mention, attached, deps.mainId());

  const entryOf = (id: string): PresetEntry | undefined => deps.cast().find((e) => e.id === id);
  const nameOf = (id: string): string => castState.nameOf(id);
  const displayCast = (): PresetEntry[] => deps.cast().map((e) => ({ ...e, name: nameOf(e.id) }));
  const rows = () => {
    const now = deps.now();
    pending = pending.filter((p) => now - p.at < SEND_TIMEOUT_MS);
    return mergeTranscripts(deps.transcripts(), pending, now);
  };

  const chips = createCastChips({
    mount: root,
    onClose: deps.closeWindow,
    startDragging: deps.startDragging,
    onPick: (id) => composer.setMention(id),
    focusField: () => composer.focus(),
  });
  const boxMount = document.createElement("div");
  boxMount.className = "yui-uc__box";
  const dock = document.createElement("div");
  dock.className = "yui-uc__dock";
  root.append(boxMount, dock);

  const box = createSurfaces({
    mount: boxMount,
    tool: { showTool() {}, finishTool() {}, hideTool() {} },
    namePlate: true,
    startDragging: deps.startDragging,
    bubbleDisplay: () => "recede",
    backlog: { read: () => backlogLines(rows(), nameOf, displayCast()) },
    onAllShown: () => lanes.allShown(),
    onShown: (shown) => lanes.boxShown(shown),
    quoteLead: (quote) =>
      youTo(quote.mention === EVERYONE ? EVERYONE : (lanes.speaker() ?? ""), nameOf),
  });
  box.el.classList.add("yui-ui--message");
  const lanes = createLaneQueue({ box });
  const castState = createCastState({ cast: deps.cast, lanes });
  const composer = createComposer({ mount: dock, cast: displayCast, allowed });
  const commands = createUnifiedCommands({
    composer,
    box,
    cast: displayCast,
    nameOf,
    isBusy: castState.isBusy,
  });
  const composingFanout = createComposingFanout((preset, composing) =>
    commands.emit({ preset, op: { op: "composing", composing } }),
  );
  let composing = false;
  composer.onComposingChange((on) => {
    composing = on;
    composingFanout.set(on, composingTargets());
  });
  const sequence = createSequence({
    emit: (event) => {
      for (const cb of routeCbs) cb(event);
    },
    onIdle: () => paint(),
  });

  function busy(): boolean {
    return castState.running() || sequence.current() !== null;
  }

  // The recipient the row and the placeholder name: a pick or typed @name, else the running send's, else the fallback; main when the rule holds that one back.
  function shown(): Mention | undefined {
    const send = sequence.current();
    const recipient =
      composer.getExplicitMention() ??
      (send
        ? recipientOf(send)
        : fallbackTarget({
            cast: deps.cast().map((e) => e.id),
            lastSpeaker: lastSpeakerOf(rows()),
            mainId: deps.mainId(),
          }));
    return recipient !== undefined && !allowed(recipient) ? deps.mainId() : recipient;
  }

  function composingTargets(): string[] {
    const recipient = shown();
    if (recipient === undefined || recipient === "") return [];
    if (recipient === EVERYONE) return deps.cast().map((entry) => entry.id);
    return [recipient];
  }

  function paint(): void {
    const recipient = shown();
    chips.render(displayCast(), castState.stateOf, recipient, allowed);
    composer.holdRecipients(
      attached.length ? t("unified.threads_hint", { name: nameOf(deps.mainId()) }) : undefined,
    );
    composer.showRecipient(
      recipient === undefined || deps.cast().length === 0
        ? undefined
        : recipientName(recipient, nameOf),
    );
    composer.setBusy(busy());
    composingFanout.set(composing, composingTargets());
  }

  lanes.onSpeaker((preset) => {
    const entry = preset === null ? undefined : entryOf(preset);
    if (preset !== null) box.plate.setName(nameOf(preset));
    if (entry) box.plate.setFace(entry);
    paint();
  });

  function refresh(): void {
    castState.prune();
    lanes.setCast(deps.cast().map((e) => e.id));
    composer.refreshCast();
    commands.refresh();
    paint();
  }

  function route(text: string, via?: UserTurnRouted["via"], skill?: SkillCall): void {
    // A spoken send names the pick or a typed @name; the fallback picks the target as for a typed send.
    const explicit = composer.getExplicitMention();
    const send = buildSend({
      text,
      mention: via ? explicit : composer.getMention(),
      cast: displayCast().filter((e) => allowed(e.id)),
      lastSpeaker: lastSpeakerOf(rows()),
      mainId: deps.mainId(),
      shuffle: shuffled,
      sendId: deps.randomId(),
    });
    if (!send) return;
    pending.push({
      sendId: send.sendId,
      text: send.text,
      to: recipientOf(send),
      at: deps.now(),
    });
    sequence.run({ ...send, via, threads: attached, ...(skill ? { skill } : {}) });
    // A picked chip is cleared by the send; a typed @name leaves the field only when the send used it.
    if (via && composer.getMention() === null && explicit !== null && allowed(explicit))
      composer.consumeMentionToken();
    composer.setMention(null);
    log.info("route", {
      targets: send.targets.length,
      mention: send.mention ?? "none",
      via: via ?? "text",
    });
    paint();
  }

  function stop(): void {
    sequence.cancel();
    lanes.stopAll();
    paint();
  }

  function stopButton(): void {
    stop();
    for (const cb of stopCbs) cb();
    log.info("stop");
  }

  composer.onSubmit((text, skill) => route(text, undefined, skill));
  composer.onChange(paint);
  composer.onStop(stopButton);

  const unsubscribeLocale = subscribeLocale(refresh);

  return {
    el: root,
    refresh,
    speechStream({ preset, op }) {
      commands.accept({ preset, op });
      switch (op.op) {
        case "busy":
          castState.setBusy(preset, op.busy);
          break;
        case "name":
          castState.setName(preset, op.name);
          if (lanes.speaker() === preset) box.plate.setName(nameOf(preset));
          composer.refreshCast();
          break;
        case "summon-input":
          // A document focus in an unfocused webview leaves the keystrokes with the pet window.
          void deps.focusWindow().then(composer.focus);
          break;
        case "threads":
          if (preset !== deps.mainId()) break;
          attached = op.threads;
          composer.setThreads(op.threads);
          break;
        case "restore-input":
          composer.restore(op.text);
          break;
        case "input-error":
          composer.showError(
            op.message,
            op.action && {
              label: op.action.label,
              onClick: () => {
                for (const cb of errorActionCbs) cb(preset);
              },
            },
          );
          break;
        case "quote":
          lanes.accept(preset, shownQuote(op, preset, displayCast()));
          break;
        case "begin":
        case "restore":
        case "push":
        case "playback":
        case "end":
        case "finish":
        case "hide":
        case "quote-signals":
        case "quote-trigger":
        case "settle-quote":
        case "clear-quote":
          lanes.accept(preset, op);
          break;
      }
      paint();
    },
    turnDone(done) {
      sequence.turnDone(done);
      paint();
    },
    voiceSegment(text) {
      if (busy()) composer.fill(text);
      else route(text, "voice");
    },
    speechOnset() {
      if (busy()) stopButton();
    },
    stop,
    onCommandControl: commands.onControl,
    onRoute: (cb) => void routeCbs.push(cb),
    onStop: (cb) => void stopCbs.push(cb),
    onInputErrorAction: (cb) => void errorActionCbs.push(cb),
    onThreadRemove: composer.onThreadRemove,
    setSkills: composer.setSkills,
    dispose() {
      composingFanout.set(false, []);
      unsubscribeLocale();
      sequence.dispose();
      composer.dispose();
      box.dispose();
      chips.dispose();
      root.remove();
    },
  };
}
