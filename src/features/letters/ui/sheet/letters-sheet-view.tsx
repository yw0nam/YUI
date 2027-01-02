/** The Letters window's card view: blush-tinted head with her face and pager, plain paragraphs, signature, past list, empty notes and inline throw-away confirm. */

import clsx from "clsx";
import {
  type PointerEvent as ReactPointerEvent,
  type Ref,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { prefersReducedMotion } from "../../../../ambient/liveliness/tier1";
import type { Letter } from "../../../../settings/letters/letters-store";
import { Button } from "../../../../ui/controls/button/button";
import { Tip, TooltipHost, type TooltipHostHandle } from "../../../../ui/controls/tooltip";
import { Glyph } from "../../../../ui/glyph/glyph";
import {
  BOLD_ICON_ATTRS,
  CHEVRON_DOWN_PATHS,
  CHEVRON_LEFT_PATHS,
  CHEVRON_PATHS,
  ICON_ATTRS,
  SMALL_CROSS_PATHS,
} from "../../../../ui/glyph/glyph-markup";
import { Icon } from "../../../../ui/glyph/icon/icon";
import { type Locale, t } from "../../../../ui/i18n";
import type { DrawStore } from "../../../../ui/react-root/draw-store";
import { RefMount } from "../../../../ui/ref-mount/ref-mount";
import { letterDate } from "./letter-date";

/** Card height cap at 100 % text; larger text sizes expand to the window's work area. */
const SHEET_CAP_PX = 500;
/** Margin left visible when the down arrow steps through a long letter. */
const READ_ON_OVERLAP_PX = 56;

export type SheetMode = "open" | "past" | "pastone" | "blank";
export type FocusTarget = "cancel" | "toss" | "body";

export interface LettersSheetDraw {
  open: Letter[];
  past: Letter[];
  mode: SheetMode;
  selectedId: string | null;
  confirm: boolean;
  shown: boolean;
  side: "left" | "right";
  name: string;
  now: number;
  locale: Locale;
  swapKey: number;
  focusIntent: { target: FocusTarget; seq: number } | null;
}

interface LettersSheetViewActions {
  onPage(delta: -1 | 1): void;
  onShowPast(): void;
  onBackFromPast(): void;
  onSelectPast(id: string): void;
  onAskThrow(): void;
  onCancelThrow(): void;
  onConfirmThrow(): void;
  onClose(): void;
  onOpenThings(): void;
  onHeight(px: number): void;
  startDragging(): void;
}

interface LettersSheetViewProps {
  store: DrawStore<LettersSheetDraw>;
  tooltip?: Ref<TooltipHostHandle>;
  face?: HTMLElement;
  actions: LettersSheetViewActions;
}

function paragraphs(text: string): string[] {
  return text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function previewLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function currentTextScale(doc: Document): number {
  const raw = getComputedStyle(doc.documentElement).getPropertyValue("--yui-text-scale");
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

export function LettersSheetView({ store, tooltip, face, actions }: LettersSheetViewProps) {
  const draw = useSyncExternalStore(store.subscribe, store.get);
  const {
    open,
    past,
    mode,
    selectedId,
    confirm,
    shown,
    side,
    name,
    now,
    locale,
    swapKey,
    focusIntent,
  } = draw;

  const shellRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const arrowWrapRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const tossRef = useRef<HTMLButtonElement>(null);
  const reportedRef = useRef(0);
  const appliedFocusSeq = useRef(0);

  const [capped, setCapped] = useState(true);
  const [scrollState, setScrollState] = useState({ canScroll: false, hasMore: false });

  // Move focus to a stable control only after a user action that unmounts the pressed button.
  useLayoutEffect(() => {
    if (!focusIntent || focusIntent.seq === appliedFocusSeq.current) return;
    appliedFocusSeq.current = focusIntent.seq;
    const target =
      focusIntent.target === "cancel"
        ? cancelRef.current
        : focusIntent.target === "toss"
          ? tossRef.current
          : bodyRef.current;
    if (target) target.focus();
  }, [focusIntent]);

  // Reset scroll to the top when switching letters or views.
  // biome-ignore lint/correctness/useExhaustiveDependencies: swapKey marks every view or page switch.
  useLayoutEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [swapKey]);

  // Measure card height and clipping on content, mode, locale or card resize.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure whenever rendered content or layout inputs change.
  useLayoutEffect(() => {
    const shell = shellRef.current;
    const card = cardRef.current;
    const body = bodyRef.current;
    const content = contentRef.current;
    const arrow = arrowWrapRef.current;
    if (!shell || !card || !body || !content || !arrow) return;

    function measure(): void {
      if (!shell || !card || !body || !arrow) return;
      const scale = currentTextScale(shell.ownerDocument);
      const isCapped = scale <= 1;
      setCapped(isCapped);

      const hasMore = body.scrollHeight - body.scrollTop - body.clientHeight > 2;
      const canScroll = body.scrollHeight - body.clientHeight > 2;
      setScrollState((prev) =>
        prev.canScroll === canScroll && prev.hasMore === hasMore ? prev : { canScroll, hasMore },
      );

      const shellStyle = getComputedStyle(shell);
      const padY =
        (Number.parseFloat(shellStyle.paddingTop) || 0) +
        (Number.parseFloat(shellStyle.paddingBottom) || 0);
      const cut = Math.max(0, body.scrollHeight - body.clientHeight);
      const naturalBox = card.offsetHeight + cut - (canScroll ? 0 : arrow.offsetHeight);
      if (naturalBox <= 0) return;

      const targetBox = isCapped ? Math.min(naturalBox, SHEET_CAP_PX) : naturalBox;
      const px = Math.ceil(targetBox + padY);
      if (Math.abs(px - reportedRef.current) > 1) {
        reportedRef.current = px;
        actions.onHeight(px);
      }
    }

    measure();
    if (typeof ResizeObserver !== "function") return;
    const ro = new ResizeObserver(measure);
    ro.observe(card);
    ro.observe(content);
    return () => ro.disconnect();
  }, [open, past, mode, selectedId, confirm, locale, swapKey]);

  function handleBodyScroll(): void {
    const body = bodyRef.current;
    if (!body) return;
    const hasMore = body.scrollHeight - body.scrollTop - body.clientHeight > 2;
    setScrollState((prev) => (prev.hasMore === hasMore ? prev : { ...prev, hasMore }));
  }

  function handleHeadPointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.button !== 0) return;
    if ((event.target as Element).closest("button")) return;
    actions.startDragging();
  }

  function handleReadOn(): void {
    const body = bodyRef.current;
    if (!body) return;
    const reduced = prefersReducedMotion();
    body.scrollBy({
      top: Math.max(40, body.clientHeight - READ_ON_OVERLAP_PX),
      behavior: reduced ? "auto" : "smooth",
    });
  }

  const openIndex = mode === "open" ? open.findIndex((l) => l.id === selectedId) : -1;
  const shownOpen = openIndex >= 0 ? open[openIndex] : undefined;
  const shownPast = mode === "pastone" ? past.find((l) => l.id === selectedId) : undefined;
  const plain = mode === "past" || mode === "blank";

  const hasNewerUnread = openIndex > 0 && open.slice(0, openIndex).some((l) => l.read_at === null);
  const hasOlderUnread =
    openIndex >= 0 && open.slice(openIndex + 1).some((l) => l.read_at === null);
  const atNewest = openIndex <= 0;
  const atOldest = openIndex < 0 || openIndex >= open.length - 1;

  const title =
    mode === "open" && shownOpen
      ? letterDate(shownOpen.written_at, now)
      : mode === "past"
        ? t("letters.past")
        : mode === "pastone" && shownPast
          ? letterDate(shownPast.written_at, now)
          : t("letters.title");

  const showBack = mode === "past" || mode === "pastone";
  const showPastButton = past.length > 0 && !confirm;

  const throwControls = confirm ? (
    <>
      <Button variant="danger" size="sm" onClick={actions.onConfirmThrow}>
        {t("letters.throw_confirm")}
      </Button>
      <Button ref={cancelRef} variant="quiet" size="sm" onClick={actions.onCancelThrow}>
        {t("letters.throw_cancel")}
      </Button>
    </>
  ) : (
    <Button
      ref={tossRef}
      variant="quiet"
      size="sm"
      className="yui-letters__toss"
      onClick={actions.onAskThrow}
    >
      {t("letters.throw_away")}
    </Button>
  );

  return (
    <TooltipHost handle={tooltip}>
      <div ref={shellRef} className="yui-letters-shell">
        <section
          ref={cardRef}
          className={clsx(
            "yui-card-window",
            "yui-letters",
            shown && "is-open",
            capped && "is-capped",
          )}
          role="dialog"
          aria-label={t("letters.title")}
          lang={locale}
          data-side={side}
        >
          <div className="yui-letters__box">
            <div
              className="yui-card-window__head yui-letters__head"
              onPointerDown={handleHeadPointerDown}
            >
              <span className="yui-card-window__kind">
                <Icon name="letter" size={60} />
              </span>
              <div className="yui-card-window__titles">
                <div className="yui-card-window__title-row">
                  {showBack && (
                    <Tip text={t("letters.back")}>
                      <Button
                        variant="quiet"
                        size="sm"
                        iconOnly
                        className="yui-letters__back"
                        aria-label={t("letters.back")}
                        onClick={mode === "pastone" ? actions.onShowPast : actions.onBackFromPast}
                      >
                        <Glyph attrs={ICON_ATTRS} paths={CHEVRON_LEFT_PATHS} />
                      </Button>
                    </Tip>
                  )}
                  <div className="yui-card-window__title">{title}</div>
                  <Tip text={t("letters.close")}>
                    <Button
                      variant="quiet"
                      size="sm"
                      iconOnly
                      className="yui-letters__close"
                      aria-label={t("letters.close")}
                      onClick={actions.onClose}
                    >
                      <Glyph attrs={ICON_ATTRS} paths={SMALL_CROSS_PATHS} />
                    </Button>
                  </Tip>
                </div>
                <div className="yui-card-window__meta yui-letters__meta">
                  {face && (
                    <RefMount
                      className="yui-card-window__face"
                      mount={(host) => {
                        host.append(face);
                        return () => face.remove();
                      }}
                      deps={[face]}
                    />
                  )}
                  <span className="yui-card-window__name" title={name}>
                    {name}
                  </span>
                  {mode === "open" && shownOpen && open.length > 1 && (
                    <div className="yui-card-window__pager">
                      <span className="yui-card-window__count" aria-live="polite">
                        {`${openIndex + 1}/${open.length}`}
                      </span>
                      <Tip text={t(hasNewerUnread ? "letters.newer_unread" : "letters.newer_aria")}>
                        <Button
                          variant="quiet"
                          size="sm"
                          iconOnly
                          className={clsx(
                            "yui-card-window__arrow",
                            "yui-letters__arrow",
                            hasNewerUnread && "is-dot",
                          )}
                          aria-disabled={atNewest || undefined}
                          aria-label={t(
                            hasNewerUnread ? "letters.newer_unread" : "letters.newer_aria",
                          )}
                          onClick={() => {
                            if (!atNewest) actions.onPage(-1);
                          }}
                        >
                          <Glyph attrs={BOLD_ICON_ATTRS} paths={CHEVRON_LEFT_PATHS} />
                        </Button>
                      </Tip>
                      <Tip text={t(hasOlderUnread ? "letters.older_unread" : "letters.older_aria")}>
                        <Button
                          variant="quiet"
                          size="sm"
                          iconOnly
                          className={clsx(
                            "yui-card-window__arrow",
                            "yui-letters__arrow",
                            hasOlderUnread && "is-dot",
                          )}
                          aria-disabled={atOldest || undefined}
                          aria-label={t(
                            hasOlderUnread ? "letters.older_unread" : "letters.older_aria",
                          )}
                          onClick={() => {
                            if (!atOldest) actions.onPage(1);
                          }}
                        >
                          <Glyph attrs={BOLD_ICON_ATTRS} paths={CHEVRON_PATHS} />
                        </Button>
                      </Tip>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <section
              ref={bodyRef}
              className={clsx(
                "yui-letters__body",
                plain && "is-plain",
                scrollState.hasMore && "is-more",
              )}
              // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable letter region must be keyboard-scrollable
              tabIndex={0}
              aria-label={t("letters.body")}
              onScroll={handleBodyScroll}
            >
              <div
                key={swapKey}
                ref={contentRef}
                className={clsx("yui-letters__content", swapKey > 0 && "is-swap")}
              >
                {mode === "open" && shownOpen ? (
                  <>
                    {paragraphs(shownOpen.text).map((para, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs are static lines of one letter
                      <p key={i}>{para}</p>
                    ))}
                    <p className="yui-letters__sign">{name}</p>
                  </>
                ) : mode === "past" ? (
                  <ul className="yui-letters__past">
                    {past.map((letter) => (
                      <li key={letter.id}>
                        <button
                          type="button"
                          className="yui-letters__past-btn"
                          onClick={() => actions.onSelectPast(letter.id)}
                        >
                          <span className="yui-letters__past-first">
                            {previewLine(letter.text)}
                          </span>
                          <span className="yui-letters__past-when">
                            {letterDate(letter.written_at, now)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : mode === "pastone" && shownPast ? (
                  <>
                    {paragraphs(shownPast.text).map((para, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs are static lines of one letter
                      <p key={i}>{para}</p>
                    ))}
                    <p className="yui-letters__sign">{name}</p>
                  </>
                ) : past.length > 0 ? (
                  <p>{t("letters.none_new")}</p>
                ) : (
                  <>
                    <p>{t("letters.none")}</p>
                    <p>
                      {t("letters.none_hint", {
                        things: t("things.name"),
                        row: t("things.own_time_title"),
                      })}
                    </p>
                  </>
                )}
              </div>
            </section>

            <div
              ref={arrowWrapRef}
              className={clsx(
                "yui-letters__on",
                scrollState.canScroll && "is-on",
                !scrollState.hasMore && "is-at-end",
              )}
            >
              <Tip text={t("letters.read_on")}>
                <Button
                  variant="quiet"
                  size="sm"
                  iconOnly
                  aria-label={t("letters.read_on")}
                  onClick={handleReadOn}
                >
                  <Glyph attrs={ICON_ATTRS} paths={CHEVRON_DOWN_PATHS} />
                </Button>
              </Tip>
            </div>

            <div className={clsx("yui-letters__foot", confirm && "is-asking")}>
              {mode === "open" && shownOpen && (
                <>
                  {throwControls}
                  {showPastButton && (
                    <Button variant="quiet" size="sm" onClick={actions.onShowPast}>
                      {t("letters.past")}
                    </Button>
                  )}
                </>
              )}

              {mode === "pastone" && shownPast && throwControls}

              {mode === "blank" &&
                (past.length > 0 ? (
                  <Button variant="quiet" size="sm" onClick={actions.onShowPast}>
                    {t("letters.past")}
                  </Button>
                ) : (
                  <Button variant="soft" size="sm" onClick={actions.onOpenThings}>
                    {t("letters.open_things", { things: t("things.name") })}
                  </Button>
                ))}
            </div>
          </div>
        </section>
      </div>
    </TooltipHost>
  );
}
