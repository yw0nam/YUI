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

/** Envelope button width and height in CSS px (mocks/character-window/letters.html). */
const MARK_SIZE_PX = 56;
/** Half of the envelope button, from centre to edge. */
const MARK_HALF_PX = MARK_SIZE_PX / 2;
/** Edge clearance inside the window so the tilted mark and its drop shadow never clip. */
const EDGE_MARGIN_PX = 8;
const MIN_CENTRE_PX = MARK_HALF_PX + EDGE_MARGIN_PX;

/** Re-read interval while the mark shows, matching the held Notepad and Mouth tape. */
const POLL_MS = 250;
/** Ignore target shifts at or under 6 px so ambient sway never jitters the mark. */
const DEAD_BAND_PX = 6;
/** Cloud tail puffs (34 px above bubble box) plus 8 px gap plus half of the 56 px mark. */
const BUBBLE_CLEAR_PX = 34 + 8 + MARK_HALF_PX;

function clampAxis(value: number, size: number): number {
  if (size <= 2 * MIN_CENTRE_PX) return size / 2;
  return Math.max(MIN_CENTRE_PX, Math.min(size - MIN_CENTRE_PX, value));
}

function clampMarkCentre(
  point: { x: number; y: number },
  size: { width: number; height: number },
): { x: number; y: number } {
  return {
    x: clampAxis(point.x, size.width),
    y: clampAxis(point.y, size.height),
  };
}

interface LetterMarkDeps {
  letters: Pick<LettersStore, "open" | "subscribe">;
  name(): string;
  place(): { x: number; y: number } | null;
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
  const on = draw.shown && draw.pos !== null;
  return (
    <>
      <div ref={posRef} className={clsx("yui-letter-mark-pos", draw.instant && "is-instant")}>
        <button
          type="button"
          className={clsx("yui-letter-mark", on && "is-on")}
          aria-label={label}
          title={label}
          aria-hidden={!on || undefined}
          tabIndex={on ? 0 : -1}
          onClick={() => {
            if (on) onPress();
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
  let lastAnnouncement = "";

  // Toggle a zero-width suffix on identical consecutive messages so aria-live still announces them.
  function nextAnnouncement(message: string): string {
    const next = message === lastAnnouncement ? `${message}\u200b` : message;
    lastAnnouncement = next;
    return next;
  }

  function readPlace(): void {
    if (disposed || !shown) return;
    const point = deps.place();
    if (!point) return;
    const ui = mount.closest<HTMLElement>(".yui-ui") ?? mount;
    const bubbleTop = bubbleTopInUi(ui);
    const y = bubbleTop === null ? point.y : Math.min(point.y, bubbleTop - BUBBLE_CLEAR_PX);
    const winW = ui.clientWidth || window.innerWidth;
    const winH = ui.clientHeight || window.innerHeight;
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
        store.set({ ...patch, pos: null });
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
