/** Minimal in-memory reopen pill for the most recent closed Artifact. */

import "./artifact-chip.css";
import { createElement, useSyncExternalStore } from "react";
import { Glyph } from "../../../../ui/glyph/glyph";
import { BOLD_ICON_ATTRS, CROSS_PATHS } from "../../../../ui/glyph/glyph-markup";
import { getLocale, type Locale, subscribe as subscribeLocale, t } from "../../../../ui/i18n";
import { createDrawStore, type DrawStore } from "../../../../ui/react-root/draw-store";
import { mountReactRoot } from "../../../../ui/react-root/mount-react-root";

export interface ArtifactChipState {
  last: { id: string; title: string } | null;
  open: boolean;
}

export interface ArtifactChip {
  setState(state: ArtifactChipState): void;
  dispose(): void;
}

interface ArtifactChipDraw {
  last: { id: string; title: string } | null;
  open: boolean;
  locale: Locale;
}

const SHEET_PATHS =
  '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>';

function ArtifactChipView({
  store,
  onReopen,
  onDismiss,
}: {
  store: DrawStore<ArtifactChipDraw>;
  onReopen: () => void;
  onDismiss: () => void;
}) {
  const { last, open } = useSyncExternalStore(store.subscribe, store.get);
  if (!last || open) return null;

  const reopenLabel = t("artifact_window.reopen_chip", { title: last.title });
  const dismissLabel = t("artifact_window.dismiss_chip");

  return createElement(
    "div",
    { className: "yui-artifact-chip" },
    createElement(
      "button",
      {
        type: "button",
        className: "yui-artifact-chip__open",
        title: reopenLabel,
        "aria-label": reopenLabel,
        onClick: onReopen,
      },
      createElement(Glyph, { attrs: BOLD_ICON_ATTRS, paths: SHEET_PATHS }),
      createElement("span", null, last.title),
    ),
    createElement(
      "button",
      {
        type: "button",
        className: "yui-artifact-chip__dismiss",
        "aria-label": dismissLabel,
        title: dismissLabel,
        onClick: onDismiss,
      },
      createElement(Glyph, { attrs: BOLD_ICON_ATTRS, paths: CROSS_PATHS }),
    ),
  );
}

export function createArtifactChip({
  mount,
  onReopen,
  onDismiss,
}: {
  mount: HTMLElement;
  onReopen: () => void;
  onDismiss: () => void;
}): ArtifactChip {
  const host = document.createElement("div");
  host.className = "yui-artifact-chip-host";
  mount.appendChild(host);

  const store = createDrawStore<ArtifactChipDraw>({
    last: null,
    open: false,
    locale: getLocale(),
  });

  const root = mountReactRoot(
    host,
    createElement(ArtifactChipView, { store, onReopen, onDismiss }),
    { name: "artifact-chip" },
  );

  let disposed = false;
  const offLocale = subscribeLocale((locale) => {
    if (!disposed) store.set({ locale });
  });

  return {
    setState(state) {
      if (disposed) return;
      store.set({ last: state.last, open: state.open });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      offLocale();
      root.unmount();
      host.remove();
    },
  };
}
