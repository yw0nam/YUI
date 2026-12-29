/** The letter mark in her pet window: envelope beside her waist while an open letter is unread. */

import "./letter-mark.css";
import clsx from "clsx";
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import type { Letter, LettersStore } from "../../../../settings/letters/letters-store";
import { Icon } from "../../../../ui/glyph/icon/icon";
import { getLocale, type Locale, subscribe as subscribeLocale, t } from "../../../../ui/i18n";
import { createDrawStore, type DrawStore } from "../../../../ui/react-root/draw-store";
import { mountReactRoot } from "../../../../ui/react-root/mount-react-root";
import { BUBBLE } from "../../../../ui/surfaces/interactive-overlay";
import { clampMarkCentre, MARK_HALF_PX } from "./mark-place";

/** Re-read interval while the mark shows, matching the held Notepad and Mouth tape. */
const POLL_MS = 250;
/** Ignore target shifts at or under 6 px so ambient sway never jitters the mark. */
const DEAD_BAND_PX = 6;
/** Cloud tail puffs (34 px above bubble box) plus 8 px gap plus half of the 56 px mark. */
const BUBBLE_CLEAR_PX = 34 + 8 + MARK_HALF_PX;

export interface LetterMarkDeps {
  letters: Pick<LettersStore, "open" | "subscribe">;
  name(): string;
  place(): { x: number; y: number } | null | Promise<{ x: number; y: number } | null>;
  onPress(): void;
}

export interface LetterMark {
  dispose(): void;
}

interface LetterMarkDraw {
  shown: boolean;
  pos: { x: number; y: number } | null;
  instant: boolean;
  announcement: string;
  locale: Locale;
}

interface LetterMarkViewProps {
  store: DrawStore<LetterMarkDraw>;
  onPress(): void;
}

function LetterMarkView({ store, onPress }: LetterMarkViewProps) {
  const draw = useSyncExternalStore(store.subscribe, store.get);
  const posRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = posRef.current;
    if (!el || !draw.pos) return;
    el.style.transform = `translate3d(${draw.pos.x - MARK_HALF_PX}px, ${draw.pos.y - MARK_HALF_PX}px, 0)`;
  }, [draw.pos]);

  const label = t("letters.mark");
  return (
    <>
      <div
        ref={posRef}
        className={clsx("yui-letter-mark-pos", draw.instant && "is-instant")}
        data-placed={draw.pos ? "" : undefined}
      >
        <button
          type="button"
          className={clsx("yui-letter-mark", draw.shown && "is-on")}
          aria-label={label}
          title={label}
          aria-hidden={!draw.shown || undefined}
          tabIndex={draw.shown ? 0 : -1}
          onClick={() => {
            if (draw.shown) onPress();
          }}
        >
          <Icon name="letter" size={56} />
        </button>
      </div>
      <div
        className="yui-letter-mark__sr-status"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {draw.announcement}
      </div>
    </>
  );
}

function unreadLetters(open: readonly Letter[]): Letter[] {
  return open.filter((l) => l.read_at === null);
}

function bubbleTopInUi(ui: HTMLElement): number | null {
  const bubble = ui.querySelector<HTMLElement>(BUBBLE);
  if (!bubble) return null;
  const bubbleRect = bubble.getBoundingClientRect();
  if (bubbleRect.height > 0) {
    return bubbleRect.top - ui.getBoundingClientRect().top;
  }
  return bubble.offsetTop > 0 ? bubble.offsetTop : null;
}

export function createLetterMark(mount: HTMLElement, deps: LetterMarkDeps): LetterMark {
  const initialUnread = unreadLetters(deps.letters.open());
  const seenUnread = new Map<string, number>(initialUnread.map((l) => [l.id, l.written_at]));

  const store = createDrawStore<LetterMarkDraw>({
    shown: initialUnread.length > 0,
    pos: null,
    instant: true,
    announcement: "",
    locale: getLocale(),
  });

  let disposed = false;
  let shown = initialUnread.length > 0;
  let currentPos: { x: number; y: number } | null = null;
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let placeSeq = 0;
  let lastAnnouncement = "";

  // Toggle a zero-width suffix on identical consecutive messages so aria-live still announces them.
  function nextAnnouncement(message: string): string {
    const next = message === lastAnnouncement ? `${message}\u200b` : message;
    lastAnnouncement = next;
    return next;
  }

  function applyPlace(point: { x: number; y: number } | null, seq: number): void {
    if (disposed || !shown || seq !== placeSeq || !point) return;
    const ui = mount.closest<HTMLElement>(".yui-ui") ?? mount;
    const bubbleTop = bubbleTopInUi(ui);
    const y = bubbleTop === null ? point.y : Math.min(point.y, bubbleTop - BUBBLE_CLEAR_PX);
    const winW = ui.clientWidth || ui.ownerDocument.defaultView?.innerWidth || 400;
    const winH = ui.clientHeight || ui.ownerDocument.defaultView?.innerHeight || 600;
    const clamped = clampMarkCentre({ x: point.x, y }, { width: winW, height: winH });

    if (currentPos === null) {
      currentPos = clamped;
      store.set({ pos: clamped, instant: true });
      return;
    }
    if (Math.hypot(clamped.x - currentPos.x, clamped.y - currentPos.y) <= DEAD_BAND_PX) return;
    currentPos = clamped;
    store.set({ pos: clamped, instant: false });
  }

  function readPlace(): void {
    if (disposed || !shown) return;
    const seq = ++placeSeq;
    const result = deps.place();
    if (result && typeof (result as Promise<unknown>).then === "function") {
      void (result as Promise<{ x: number; y: number } | null>).then(
        (point) => applyPlace(point, seq),
        () => {},
      );
    } else {
      applyPlace(result as { x: number; y: number } | null, seq);
    }
  }

  function startPoll(): void {
    if (pollTimer !== undefined) return;
    readPlace();
    pollTimer = setInterval(readPlace, POLL_MS);
  }

  function stopPoll(): void {
    if (pollTimer === undefined) return;
    clearInterval(pollTimer);
    pollTimer = undefined;
  }

  function syncFromStore(): void {
    if (disposed) return;
    const unread = unreadLetters(deps.letters.open());
    const hasNew = unread.some((l) => seenUnread.get(l.id) !== l.written_at);
    seenUnread.clear();
    for (const l of unread) seenUnread.set(l.id, l.written_at);

    const nextShown = unread.length > 0;
    const patch: Partial<LetterMarkDraw> = {};
    if (hasNew) {
      patch.announcement = nextAnnouncement(t("letters.arrived", { name: deps.name() }));
    }
    if (nextShown !== shown) {
      shown = nextShown;
      patch.shown = nextShown;
      if (nextShown) {
        currentPos = null;
        store.set(patch);
        startPoll();
        return;
      }
      stopPoll();
    }
    if (Object.keys(patch).length > 0) store.set(patch);
  }

  const container = document.createElement("div");
  container.className = "yui-letter-mark-root";
  mount.append(container);

  const root = mountReactRoot(container, <LetterMarkView store={store} onPress={deps.onPress} />, {
    name: "letter-mark",
  });

  if (shown) startPoll();

  const offLetters = deps.letters.subscribe(syncFromStore);
  const offLocale = subscribeLocale((locale) => {
    if (!disposed) store.set({ locale });
  });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      stopPoll();
      offLetters();
      offLocale();
      root.unmount();
      container.remove();
    },
  };
}
