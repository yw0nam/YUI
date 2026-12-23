/** The Artifact chip as drawn: a floating chip that reopens the last closed Artifact, and its cross. */

import { useSyncExternalStore } from "react";
import { FloatingChipContent } from "../../../../ui/chips/floating-chip/floating-chip-content";
import { FloatingChipCross } from "../../../../ui/chips/floating-chip/floating-chip-cross";
import { Icon } from "../../../../ui/glyph/icon/icon";
import { type Locale, t } from "../../../../ui/i18n";
import type { DrawStore } from "../../../../ui/react-root/draw-store";

export interface ArtifactChipState {
  last: { id: string; title: string } | null;
  open: boolean;
}

export interface ArtifactChipDraw extends ArtifactChipState {
  /** Changes on a locale switch, so the labels render again. */
  locale: Locale;
}

interface ArtifactChipViewProps {
  store: DrawStore<ArtifactChipDraw>;
  onReopen: () => void;
  onDismiss: () => void;
}

export function ArtifactChipView({ store, onReopen, onDismiss }: ArtifactChipViewProps) {
  const { last, open } = useSyncExternalStore(store.subscribe, store.get);
  if (!last || open) return null;
  const reopen = t("artifact_window.reopen_chip", { title: last.title });
  const dismiss = t("artifact_window.dismiss_chip");
  return (
    <div className="yui-floating-chip yui-floating-chip--split yui-artifact-chip">
      <button
        type="button"
        className="yui-floating-chip__open yui-artifact-chip__open"
        title={reopen}
        aria-label={reopen}
        onClick={onReopen}
      >
        <FloatingChipContent icon={<Icon name="doc" size={18} />} label={last.title} />
      </button>
      <FloatingChipCross aria-label={dismiss} title={dismiss} onClick={onDismiss} />
    </div>
  );
}
