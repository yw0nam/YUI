/** Her side of the Quit take: answers in place or takes the held pill, holds it, and pushes one turn after a put-back. */

import type { CharacterAvailability } from "../../../ambient/availability/character-availability";
import type { EmotionId, Holding } from "../../../contract";
import type { EventBus } from "../../../dispatcher/core/event-bus";
import type { MenuHold, MenuHoldRect } from "../../../io/bridge/settings-bridge";
import { createShuffleBag } from "../../../io/voice/filler/shuffle-bag";
import type { SpeechPlayback } from "../../../io/voice/tts/speech-playback";
import { createLogger } from "../../../logger";
import { type FaceLease, HELD_PILL_CLIP_IDS, type Renderer } from "../../../renderer";
import type { PlayfulGate } from "../dispatcher/playful-gate";

const log = createLogger("quit-take");

export interface QuitTakeDeps {
  gate: Pick<PlayfulGate, "etiquetteAllows">;
  availability: Pick<CharacterAvailability, "isStanding" | "isConversationFree" | "canClaimBody">;
  /** `setHeldPill` refuses a take (false) while a take is active, before the release beat of a return, and when the clips are not loaded; `contact`, `at_chest` and `release` always carry a rect; a beat that cannot be projected arrives as `dropped`. */
  renderer: Pick<Renderer, "setHeldPill" | "onHeldPill" | "showFace" | "preloadMotion">;
  bus: Pick<EventBus, "push">;
  speech: Pick<SpeechPlayback, "speakAsideAndWait">;
  /** The quit_confirm tier in the current language. */
  lines(): string[];
  /** The emotion in use for quit_confirm, or null for no emotion. */
  askingFace(): EmotionId | null;
  labels(): { label: string; heldLabel: string };
  now?: () => number;
}

export interface QuitTake {
  /** Resolves once the answer is in `hold()` (or reported, for `in_place`). */
  request(side: "left" | "right"): Promise<void>;
  putBack(): void;
  hover(over: "slot" | "held" | null): void;
  /** The menu closed (also the path of a confirmed quit, whose close comes first): she lets go. */
  drop(): void;
  hold(): MenuHold | undefined;
  /** Whether she holds the Quit pill this moment. */
  holding(): Holding;
  subscribe(cb: () => void): () => void;
  dispose(): void;
}

type Phase = "reach" | "carry" | "held" | "return" | null;

export function createQuitTake(deps: QuitTakeDeps): QuitTake {
  const now = deps.now ?? Date.now;
  const lineBag = createShuffleBag();
  const subscribers = new Set<() => void>();
  let holdValue: MenuHold | undefined;
  let phase: Phase = null;
  /** A request awaiting its clips; a drop or dispose cancels it. */
  let pending: { cancelled: boolean } | null = null;
  let returning = false;
  let turnPushed = false;
  let lineSaid = false;
  const facesShown: string[] = [];
  let spokenAside: string | undefined;
  // Bumped per take and on dispose, so a stale take's aside or turn settles nothing.
  let takeToken = 0;
  let asideSettlement: Promise<void> | null = null;
  let asideSettled = true;
  let takeMirror = false;
  let faceLease: FaceLease | null = null;
  let droppedEvents = 0;
  let disposed = false;

  function notify(): void {
    for (const cb of [...subscribers]) {
      try {
        cb();
      } catch (err) {
        log.warn("subscriber_failed", { error: String(err) });
      }
    }
  }

  function setHold(next: MenuHold | undefined): void {
    if (holdValue === next) return;
    holdValue = next;
    notify();
  }

  /** Subscribers read `in_place` synchronously; the silent clear keeps it from answering a later pick. */
  function reportInPlace(): void {
    holdValue = { phase: "in_place" };
    notify();
    holdValue = undefined;
  }

  function resetTake(): void {
    phase = null;
    returning = false;
    turnPushed = false;
    lineSaid = false;
    takeMirror = false;
  }

  /** Shows the new face first, then gives the old lease back. */
  function showFace(id: EmotionId): void {
    facesShown.push(id);
    const next = deps.renderer.showFace({ id });
    const previous = faceLease;
    faceLease = next;
    previous?.release();
  }

  /** Shows quit_confirm's emotion, or gives her face back so she rests on her own. */
  function showAskingFace(): void {
    const id = deps.askingFace();
    if (id === null) releaseFace();
    else showFace(id);
  }

  function releaseFace(): void {
    const lease = faceLease;
    faceLease = null;
    lease?.release();
  }

  function releaseFaceAfterHold(): void {
    const lease = faceLease;
    faceLease = null;
    lease?.releaseAfterHold();
  }

  function cancelPending(): void {
    if (pending === null) return;
    pending.cancelled = true;
    pending = null;
  }

  function pushTurn(): void {
    if (!returning || turnPushed) return;
    turnPushed = true;
    const token = takeToken;
    const emit = (): void => {
      if (token !== takeToken) return;
      const face = facesShown[facesShown.length - 1];
      deps.bus.push({
        source: "os_event_watcher",
        event_name: "proactive.ui_quit_cancelled",
        ts: now(),
        payload: {
          reacted: {
            ...(face !== undefined ? { face } : {}),
            ...(spokenAside !== undefined ? { said: spokenAside } : {}),
          },
        },
      });
    };
    if (asideSettled || asideSettlement === null) {
      emit();
      return;
    }
    void asideSettlement.then(emit);
  }

  function refuse(): void {
    releaseFace();
    resetTake();
    reportInPlace();
  }

  function canTake(): boolean {
    return (
      deps.gate.etiquetteAllows() &&
      deps.availability.isStanding() &&
      deps.availability.isConversationFree() &&
      deps.availability.canClaimBody()
    );
  }

  async function request(side: "left" | "right"): Promise<void> {
    if (disposed || pending !== null || (phase !== null && phase !== "return")) return;
    if (!canTake()) {
      refuse();
      return;
    }
    facesShown.length = 0;
    spokenAside = undefined;
    takeToken += 1;
    asideSettlement = null;
    asideSettled = true;
    showFace("surprised");
    const token = { cancelled: false };
    pending = token;
    try {
      await Promise.all(HELD_PILL_CLIP_IDS.map((id) => deps.renderer.preloadMotion(id)));
    } catch (err) {
      pending = null;
      log.warn("preload_failed", { error: String(err) });
      if (token.cancelled || disposed) return;
      refuse();
      return;
    } finally {
      if (pending === token) pending = null;
    }
    if (token.cancelled || disposed) return;
    resetTake();
    if (!deps.renderer.setHeldPill({ phase: "take", mirror: side === "right", ...deps.labels() })) {
      refuse();
      return;
    }
    takeMirror = side === "right";
    phase = "reach";
    setHold({ phase: "reach" });
  }

  function putBack(): void {
    if (disposed) return;
    if (phase === "reach") {
      deps.renderer.setHeldPill(null);
      releaseFace();
      resetTake();
      setHold(undefined);
      return;
    }
    if ((phase !== "carry" && phase !== "held") || returning) return;
    returning = true;
    showFace("happy");
    const droppedBefore = droppedEvents;
    const started = deps.renderer.setHeldPill({
      phase: "return",
      mirror: takeMirror,
      ...deps.labels(),
    });
    if (started || droppedEvents !== droppedBefore) return;
    deps.renderer.setHeldPill(null);
    releaseFace();
    pushTurn();
    resetTake();
    setHold(undefined);
  }

  function hover(over: "slot" | "held" | null): void {
    if (disposed || phase !== "held" || returning) return;
    if (over === "slot") showFace("happy");
    else if (over === "held") showFace("surprised");
    else showAskingFace();
  }

  function drop(): void {
    if (disposed) return;
    cancelPending();
    if (phase === "return") {
      releaseFaceAfterHold();
      resetTake();
      setHold(undefined);
      return;
    }
    deps.renderer.setHeldPill(null);
    releaseFace();
    pushTurn();
    resetTake();
    setHold(undefined);
  }

  function onContact(rect: MenuHoldRect): void {
    if (phase !== "reach") return;
    phase = "carry";
    setHold({ phase: "carry", rect });
  }

  function onAtChest(rect: MenuHoldRect): void {
    if (phase !== "carry" || returning) return;
    phase = "held";
    setHold({ phase: "held", rect });
    showAskingFace();
    if (lineSaid) return;
    lineSaid = true;
    if (!deps.availability.isConversationFree()) return;
    const line = lineBag.draw(deps.lines());
    if (line !== undefined) {
      const token = takeToken;
      asideSettled = false;
      asideSettlement = deps.speech.speakAsideAndWait(line, "quit_confirm").then(
        (outcome) => {
          if (token !== takeToken) return;
          if (outcome === "spoken") spokenAside = line;
          asideSettled = true;
        },
        () => {
          if (token === takeToken) asideSettled = true;
        },
      );
    }
  }

  function onRelease(rect: MenuHoldRect): void {
    if (!returning || (phase !== "carry" && phase !== "held")) return;
    phase = "return";
    setHold({ phase: "return", rect });
    pushTurn();
  }

  function onDone(): void {
    if (pending !== null || !returning) return;
    pushTurn();
    releaseFaceAfterHold();
    resetTake();
    setHold(undefined);
  }

  function onDropped(): void {
    droppedEvents += 1;
    if (pending !== null) return;
    pushTurn();
    releaseFace();
    resetTake();
    setHold(undefined);
  }

  const offHeldPill = deps.renderer.onHeldPill((event) => {
    if (disposed) return;
    if (event.beat === "contact") onContact(event.rect);
    else if (event.beat === "at_chest") onAtChest(event.rect);
    else if (event.beat === "release") onRelease(event.rect);
    else if (event.beat === "done") onDone();
    else onDropped();
  });

  return {
    request,
    putBack,
    hover,
    drop,
    hold: () => holdValue,
    holding: () =>
      holdValue?.phase === "carry" || holdValue?.phase === "held" ? "quit_pill" : null,
    subscribe(cb) {
      subscribers.add(cb);
      return () => {
        subscribers.delete(cb);
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      takeToken += 1;
      cancelPending();
      offHeldPill();
      deps.renderer.setHeldPill(null);
      releaseFace();
      resetTake();
      setHold(undefined);
      subscribers.clear();
    },
  };
}
