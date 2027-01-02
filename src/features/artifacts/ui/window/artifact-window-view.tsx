/** Read-only Artifact window facade rendered with React in one root. */

import "./artifact-window.css";
import "../report/artifact-report.css";
import { createRef } from "react";
import type { TooltipHostHandle } from "../../../../ui/controls/tooltip";
import { copyText } from "../../../../ui/copy-text/copy-text";
import { getLocale, subscribe as subscribeLocale, t } from "../../../../ui/i18n";
import { createDrawStore } from "../../../../ui/react-root/draw-store";
import { mountReactRoot } from "../../../../ui/react-root/mount-react-root";
import { artifactHtmlText } from "../../io/artifact-html";
import type { ArtifactPayload } from "../../io/artifact-types";
import { ArtifactSheet, type ArtifactWindowDraw } from "./artifact-sheet";

const COPY_RESET_MS = 1800;
const COPY_FAIL_RESET_MS = 2000;
const UPDATE_FLASH_MS = 320;

export interface ArtifactWindowView {
  show(payload: ArtifactPayload): void;
  enter(side: "left" | "right"): void;
  close(generation: number): void;
  onClose(cb: (generation: number) => void): () => void;
  onPresented(cb: (generation: number, version: number) => void): () => void;
  onOpenLink(cb: (generation: number, version: number, linkId: string) => void): () => void;
  dispose(): void;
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

  const tooltip = createRef<TooltipHostHandle>();
  const container = document.createElement("div");
  container.className = "yui-artifact-root";
  deps.mount.append(container);

  const root = mountReactRoot(
    container,
    <ArtifactSheet
      store={store}
      tooltip={tooltip}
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
      tooltip.current?.close();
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
