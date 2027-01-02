/** React view component for the read-only Artifact window sheet. */

import clsx from "clsx";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, Ref } from "react";
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { Button } from "../../../../ui/controls/button/button";
import { Tip, TooltipHost, type TooltipHostHandle } from "../../../../ui/controls/tooltip";
import { Glyph } from "../../../../ui/glyph/glyph";
import { CHECK_PATHS, CROSS_PATHS, ICON_ATTRS } from "../../../../ui/glyph/glyph-markup";
import { Icon } from "../../../../ui/glyph/icon/icon";
import { type Locale, t } from "../../../../ui/i18n";
import type { DrawStore } from "../../../../ui/react-root/draw-store";
import { sanitizeArtifactHtml } from "../../io/artifact-html";
import type { ArtifactPayload } from "../../io/artifact-types";
import { CodeHighlight } from "../code-highlight";
import { renderArtifactMarkdown } from "../safe-markdown";

const COPY_PATHS =
  '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>';

export type CopyState = "idle" | "copied" | "failed";

export interface ArtifactWindowDraw {
  payload: ArtifactPayload | null;
  side: "left" | "right";
  entered: boolean;
  closing: boolean;
  instant: boolean;
  updating: boolean;
  copyState: CopyState;
  announcement: string;
  locale: Locale;
}

function formatClock(shownAt: number): string {
  const date = new Date(shownAt);
  if (Number.isNaN(date.getTime())) return "";
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export interface ArtifactSheetProps {
  store: DrawStore<ArtifactWindowDraw>;
  tooltip?: Ref<TooltipHostHandle>;
  startDragging: () => void;
  onCopy: () => void;
  onClose: (generation: number) => void;
  onPresented: (generation: number, version: number) => void;
  onOpenLink: (generation: number, version: number, linkId: string) => void;
}

export function ArtifactSheet({
  store,
  tooltip,
  startDragging,
  onCopy,
  onClose,
  onPresented,
  onOpenLink,
}: ArtifactSheetProps) {
  const draw = useSyncExternalStore(store.subscribe, store.get);
  const { payload, side, entered, closing, instant, updating, copyState, announcement, locale } =
    draw;

  const bodyRef = useRef<HTMLDivElement>(null);
  const proseRef = useRef<HTMLDivElement>(null);
  const prevSheetRef = useRef<string | null>(null);
  const lastPresentedRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (!payload) {
      prevSheetRef.current = null;
      return;
    }

    const body = bodyRef.current;
    const sheet = `${payload.kind}:${payload.id}`;
    const isInPlace = payload.updated && prevSheetRef.current === sheet;
    const savedScroll = body ? body.scrollTop : 0;

    if (payload.kind === "markdown") {
      proseRef.current?.replaceChildren(renderArtifactMarkdown(payload.content, payload.links));
    } else if (payload.kind === "html") {
      proseRef.current?.replaceChildren(
        sanitizeArtifactHtml(payload.content, payload.links).fragment,
      );
    }

    if (body) {
      body.scrollTop = isInPlace ? savedScroll : 0;
    }

    prevSheetRef.current = sheet;

    const presentedKey = `${payload.generation}:${payload.version}`;
    if (lastPresentedRef.current !== presentedKey) {
      lastPresentedRef.current = presentedKey;
      onPresented(payload.generation, payload.version);
    }
  }, [payload, onPresented]);

  function handleHeadPointerDown(event: ReactPointerEvent<HTMLElement>): void {
    if (event.button !== 0) return;
    if ((event.target as Element | null)?.closest("button")) return;
    startDragging();
  }

  function handleBodyClick(event: ReactMouseEvent<HTMLDivElement>): void {
    if (!payload) return;
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>(
      "[data-artifact-link-id]",
    );
    const linkId = button?.dataset.artifactLinkId;
    if (!linkId) return;
    event.preventDefault();
    onOpenLink(payload.generation, payload.version, linkId);
  }

  const stamp = [
    payload?.updated && t("artifact_window.updated"),
    payload && formatClock(payload.shownAt),
  ]
    .filter(Boolean)
    .join(" · ");
  const copyAriaLabel =
    copyState === "copied"
      ? t("artifact_window.copied")
      : copyState === "failed"
        ? t("artifact_window.copy_failed")
        : t("artifact_window.copy");
  const copyTextLabel =
    copyState === "failed" ? t("artifact_window.copy_failed") : t("artifact_window.copy");
  const closeLabel = t("artifact_window.close");

  return (
    <TooltipHost handle={tooltip}>
      <div className="yui-artifact-shell">
        {payload ? (
          <section
            className={clsx(
              "yui-artifact-window",
              entered && "is-entered",
              closing && "is-closing",
              instant && "is-instant",
              updating && "is-updating",
            )}
            data-side={side}
            data-density="compact"
            lang={locale}
            aria-label={payload.title}
          >
            <header className="yui-artifact__head" onPointerDown={handleHeadPointerDown}>
              <Icon name="doc" size={28} />
              <div className="yui-artifact__title-block">
                <h1 className="yui-artifact__title">{payload.title}</h1>
                <div className="yui-artifact__meta">
                  {payload.kind === "code" && payload.language?.trim() && (
                    <span className="yui-artifact__kind-pill">{payload.language.trim()}</span>
                  )}
                  <span className="yui-artifact__name">{payload.name}</span>
                  {stamp !== "" && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className={clsx(payload.updated && "yui-artifact__fresh")}>
                        {stamp}
                      </span>
                    </>
                  )}
                </div>
              </div>
              <div className="yui-artifact__actions">
                <Button
                  size="sm"
                  className={clsx(
                    "yui-artifact__copy",
                    copyState === "copied" && "is-copied",
                    copyState === "failed" && "is-copy-failed",
                  )}
                  aria-label={copyAriaLabel}
                  onClick={onCopy}
                >
                  <span className="yui-artifact__copy-icon-wrap" aria-hidden="true">
                    <Glyph attrs={{ ...ICON_ATTRS, className: "icon-copy" }} paths={COPY_PATHS} />
                    <Glyph attrs={{ ...ICON_ATTRS, className: "icon-check" }} paths={CHECK_PATHS} />
                  </span>
                  <span>{copyTextLabel}</span>
                </Button>
                <Tip text={closeLabel}>
                  <Button
                    variant="quiet"
                    iconOnly
                    aria-label={closeLabel}
                    onClick={() => onClose(payload.generation)}
                  >
                    <Glyph attrs={ICON_ATTRS} paths={CROSS_PATHS} />
                  </Button>
                </Tip>
              </div>
            </header>

            {/* biome-ignore lint/a11y/noStaticElementInteractions: delegates clicks from rendered link buttons */}
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: native <button> elements fire click on Enter/Space */}
            <div
              ref={bodyRef}
              className={clsx("yui-artifact__body", updating && "is-flash")}
              onClick={handleBodyClick}
            >
              {payload.kind === "markdown" ? (
                <div key="markdown" ref={proseRef} className="yui-artifact__prose" />
              ) : payload.kind === "html" ? (
                <div key="html" ref={proseRef} className="yui-report" />
              ) : payload.kind === "code" ? (
                <pre className="yui-artifact__code-pre">
                  <CodeHighlight content={payload.content} language={payload.language} />
                </pre>
              ) : (
                <pre className="yui-artifact__text">{payload.content}</pre>
              )}
            </div>
          </section>
        ) : null}

        <div className="yui-artifact__sr-only" role="status" aria-live="polite">
          {announcement}
        </div>
      </div>
    </TooltipHost>
  );
}
