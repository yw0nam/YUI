/** Minimal in-memory reopen pill for the most recent closed Artifact. */

import "./artifact-chip.css";
import { createElement } from "react";
import { getLocale, subscribe as subscribeLocale } from "../../../../ui/i18n";
import { createDrawStore } from "../../../../ui/react-root/draw-store";
import { mountReactRoot } from "../../../../ui/react-root/mount-react-root";
import {
  type ArtifactChipDraw,
  type ArtifactChipState,
  ArtifactChipView,
} from "./artifact-chip-view";

export interface ArtifactChip {
  setState(state: ArtifactChipState): void;
  dispose(): void;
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
