/** Pet window wiring for the read-only Artifact window, reopen chip, and show_artifact tool. */

import type { ClientTool } from "../../../../io/chat/tools/client-tools";
import { createArtifactBridge } from "../../io/bridge/artifact-bridge";
import { createShowArtifactTool } from "../../io/show-artifact-tool";
import { createArtifactWindowController } from "../../io/window/artifact-window";
import { createArtifactChip } from "../../ui/chip/artifact-chip";
import {
  type ArtifactAvoidTarget,
  artifactRectBesidePet,
  artifactRectInPlace,
} from "./artifact-placement";

export function wireArtifactWindow(deps: {
  presetId: string | null;
  chipMount: HTMLElement;
  openUrl(url: string): Promise<void>;
  avoid?: () => ArtifactAvoidTarget | null | Promise<ArtifactAvoidTarget | null>;
  away?: { get(): boolean; subscribe(cb: (hidden: boolean) => void): () => void };
}): {
  tool: ClientTool;
  clearHistory(): void;
  dispose(): void;
} {
  const bridge = createArtifactBridge(undefined, { windowKind: "pet" });
  const controller = createArtifactWindowController({
    presetId: deps.presetId,
    rect: (kind) => artifactRectBesidePet(kind, deps.avoid),
    rectInPlace: artifactRectInPlace,
    bridge,
    openUrl: deps.openUrl,
    away: deps.away,
  });
  const chip = createArtifactChip({
    mount: deps.chipMount,
    onReopen: () => {
      void controller.reopen();
    },
    onDismiss: () => controller.clearHistory(),
  });
  const offState = controller.onState((state) => chip.setState(state));
  const tool = createShowArtifactTool({ show: controller.show });

  return {
    tool,
    clearHistory: controller.clearHistory,
    dispose() {
      offState();
      chip.dispose();
      controller.dispose();
      bridge.dispose();
    },
  };
}
