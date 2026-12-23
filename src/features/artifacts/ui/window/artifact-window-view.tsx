/** Read-only Artifact window view rendered with React in one root. */

import "./artifact-window.css";
import "../report/artifact-report.css";
import clsx from "clsx";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { copyText } from "../../../../ui/copy-text/copy-text";
import { Glyph } from "../../../../ui/glyph/glyph";
import { CHECK_PATHS, CROSS_PATHS, ICON_ATTRS } from "../../../../ui/glyph/glyph-markup";
import { getLocale, type Locale, subscribe as subscribeLocale, t } from "../../../../ui/i18n";
import { createDrawStore, type DrawStore } from "../../../../ui/react-root/draw-store";
import { mountReactRoot } from "../../../../ui/react-root/mount-react-root";
import { artifactHtmlText, sanitizeArtifactHtml } from "../../io/artifact-html";
import type { ArtifactPayload } from "../../io/artifact-types";
import { CodeHighlight } from "../code-highlight";
import { renderArtifactMarkdown } from "../safe-markdown";

const COPY_RESET_MS = 1800;
const COPY_FAIL_RESET_MS = 2000;
const UPDATE_FLASH_MS = 320;
const COPY_PATHS =
  '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>';

export interface ArtifactWindowView {
  show(payload: ArtifactPayload): void;
  enter(side: "left" | "right"): void;
  close(generation: number): void;
  onClose(cb: (generation: number) => void): () => void;
  onPresented(cb: (generation: number, version: number) => void): () => void;
  onOpenLink(cb: (generation: number, version: number, linkId: string) => void): () => void;
  dispose(): void;
}

type CopyState = "idle" | "copied" | "failed";

interface ArtifactWindowDraw {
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

function countLines(content: string): number {
  if (content === "") return 0;
  let count = 1;
  for (let i = 0; i < content.length; i++) {
    if (content.charCodeAt(i) === 10) count++;
  }
  return count;
}

function formatClock(shownAt: number): string {
  const date = new Date(shownAt);
  if (Number.isNaN(date.getTime())) return "";
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function kindLabelOf(payload: ArtifactPayload): string {
  if (payload.kind === "markdown") return t("artifact_window.kind_markdown");
  if (payload.kind === "text") return t("artifact_window.kind_text");
  if (payload.kind === "html") return "HTML";
  return payload.language?.trim() || "code";
}

interface ArtifactSheetProps {
  store: DrawStore<ArtifactWindowDraw>;
  startDragging: () => void;
  onCopy: () => void;
  onClose: (generation: number) => void;
  onPresented: (generation: number, version: number) => void;
  onOpenLink: (generation: number, version: number, linkId: string) => void;
}

function ArtifactSheet({
  store,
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

  const lines = payload ? countLines(payload.content) : 0;
  const clock = payload ? formatClock(payload.shownAt) : "";
  const copyAriaLabel =
    copyState === "copied"
      ? t("artifact_window.copied")
      : copyState === "failed"
        ? t("artifact_window.copy_failed")
        : t("artifact_window.copy");
  const copyTextLabel =
    copyState === "failed" ? t("artifact_window.copy_failed") : t("artifact_window.copy");

  return (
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
            <div className="yui-artifact__title-block">
              <h1 className="yui-artifact__title">{payload.title}</h1>
              <div className="yui-artifact__meta">
                <span
                  className="yui-artifact__kind-pill"
                  data-mono={payload.kind === "code" ? "true" : "false"}
                >
                  {kindLabelOf(payload)}
                </span>
                <span className="yui-artifact__meta-sep" aria-hidden="true">
                  ·
                </span>
                <span>{t("artifact_window.attribution", { name: payload.name })}</span>
                {payload.kind !== "html" && (
                  <>
                    <span className="yui-artifact__meta-sep" aria-hidden="true">
                      ·
                    </span>
                    <span>{t("artifact_window.lines", { n: lines })}</span>
                  </>
                )}
                {(payload.updated || clock !== "") && (
                  <>
                    <span className="yui-artifact__meta-sep" aria-hidden="true">
                      ·
                    </span>
                    <span className={clsx("yui-artifact__stamp", payload.updated && "is-fresh")}>
                      {payload.updated && (
                        <span className="yui-artifact__stamp-dot" aria-hidden="true" />
                      )}
                      <span>
                        {payload.updated
                          ? clock !== ""
                            ? `${t("artifact_window.updated")} · ${clock}`
                            : t("artifact_window.updated")
                          : clock}
                      </span>
                    </span>
                  </>
                )}
              </div>
            </div>
            <div className="yui-artifact__actions">
              <button
                type="button"
                className={clsx(
                  "yui-artifact__copy",
                  copyState === "copied" && "is-copied",
                  copyState === "failed" && "is-copy-failed",
                )}
                aria-label={copyAriaLabel}
                onClick={onCopy}
              >
                <span className="yui-artifact__copy-icon-wrap" aria-hidden="true">
                  <Glyph
                    attrs={{ ...ICON_ATTRS, className: "icon-copy" }}
                    paths={COPY_PATHS}
                  />
                  <Glyph attrs={{ ...ICON_ATTRS, className: "icon-check" }} paths={CHECK_PATHS} />
                </span>
                <span>{copyTextLabel}</span>
              </button>
              <button
                type="button"
                className="yui-artifact__close"
                aria-label={t("artifact_window.close")}
                title={t("artifact_window.close")}
                onClick={() => onClose(payload.generation)}
              >
                <Glyph attrs={ICON_ATTRS} paths={CROSS_PATHS} />
              </button>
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
              <div className="yui-artifact__code-surface">
                <div className="yui-artifact__code-bar">
                  <span className="yui-artifact__code-lang">
                    {payload.language?.trim() || "code"}
                  </span>
                  <span>{t("artifact_window.lines", { n: lines })}</span>
                </div>
                <pre className="yui-artifact__code-pre">
                  <CodeHighlight content={payload.content} language={payload.language} />
                </pre>
              </div>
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
  );
}

export function createArtifactWindowView(deps: {
  mount: HTMLElement;
  startDragging: () => void;
}): ArtifactWindowView {
  const closeHandlers = new Set<(generation: number) => void>();
  const presentedHandlers = new Set<(generation: number, version: number) => void>();
  const openLinkHandlers = new Set<(generation: number, version: number, linkId: string) => void>();

  const store = createDrawStore<ArtifactWindowDraw>({
    payload: null,
    side: "right",
    entered: false,
    closing: false,
    instant: false,
    updating: false,
    copyState: "idle",
    announcement: "",
    locale: getLocale(),
  });

  let disposed = false;
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let updateTimer: ReturnType<typeof setTimeout> | undefined;
  let copyToken = 0;
  let lastAnnouncement = "";

  // Toggle a zero-width suffix on identical consecutive messages so aria-live still announces them.
  function announce(message: string): string {
    const next = message === lastAnnouncement ? `${message}\u200b` : message;
    lastAnnouncement = next;
    return next;
  }

  function emitClose(generation: number): void {
    for (const cb of closeHandlers) cb(generation);
  }

  function emitPresented(generation: number, version: number): void {
    for (const cb of presentedHandlers) cb(generation, version);
  }

  function emitOpenLink(generation: number, version: number, linkId: string): void {
    for (const cb of openLinkHandlers) cb(generation, version, linkId);
  }

  function handleCopy(): void {
    const current = store.get().payload;
    if (!current || disposed) return;
    const token = ++copyToken;
    clearTimeout(copyTimer);
    const report = current.kind === "html" ? container.querySelector(".yui-report") : null;
    const text = report ? artifactHtmlText(report) : current.content;
    void copyText(text).then((ok) => {
      if (disposed || token !== copyToken) return;
      if (ok) {
        store.set({
          copyState: "copied",
          announcement: announce(t("artifact_window.announce_copied")),
        });
        copyTimer = setTimeout(() => {
          if (!disposed && token === copyToken) store.set({ copyState: "idle" });
        }, COPY_RESET_MS);
      } else {
        store.set({
          copyState: "failed",
          announcement: announce(t("artifact_window.announce_copy_failed")),
        });
        copyTimer = setTimeout(() => {
          if (!disposed && token === copyToken) store.set({ copyState: "idle" });
        }, COPY_FAIL_RESET_MS);
      }
    });
  }

  function handleKeyDown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || disposed) return;
    const current = store.get().payload;
    if (!current) return;
    event.preventDefault();
    emitClose(current.generation);
  }

  const container = document.createElement("div");
  container.className = "yui-artifact-root";
  deps.mount.append(container);

  const root = mountReactRoot(
    container,
    <ArtifactSheet
      store={store}
      startDragging={deps.startDragging}
      onCopy={handleCopy}
      onClose={emitClose}
      onPresented={emitPresented}
      onOpenLink={emitOpenLink}
    />,
    { name: "artifact-window" },
  );

  document.addEventListener("keydown", handleKeyDown);
  const offLocale = subscribeLocale((locale) => {
    if (!disposed) store.set({ locale });
  });

  return {
    show(payload) {
      if (disposed) return;
      const prev = store.get().payload;
      const isInPlace = payload.updated && prev !== null && prev.id === payload.id;

      clearTimeout(copyTimer);
      copyToken++;
      clearTimeout(updateTimer);

      store.set({
        payload,
        closing: false,
        copyState: "idle",
        updating: isInPlace,
        announcement: isInPlace
          ? announce(t("artifact_window.announce_updated"))
          : store.get().announcement,
      });

      if (isInPlace) {
        updateTimer = setTimeout(() => {
          if (!disposed) store.set({ updating: false });
        }, UPDATE_FLASH_MS);
      }
    },

    enter(side) {
      if (disposed) return;
      store.set({ side, instant: true, entered: false, closing: false });
      void container.querySelector<HTMLElement>(".yui-artifact-window")?.offsetWidth;
      store.set({ instant: false, entered: true });
    },

    close(generation) {
      if (disposed) return;
      if (store.get().payload?.generation !== generation) return;
      store.set({ closing: true });
    },

    onClose(cb) {
      closeHandlers.add(cb);
      return () => closeHandlers.delete(cb);
    },

    onPresented(cb) {
      presentedHandlers.add(cb);
      return () => presentedHandlers.delete(cb);
    },

    onOpenLink(cb) {
      openLinkHandlers.add(cb);
      return () => openLinkHandlers.delete(cb);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(copyTimer);
      clearTimeout(updateTimer);
      document.removeEventListener("keydown", handleKeyDown);
      offLocale();
      closeHandlers.clear();
      presentedHandlers.clear();
      openLinkHandlers.clear();
      root.unmount();
      container.remove();
    },
  };
}
