/** Pet window wiring for the read-only Artifact window, reopen chip, show_artifact tool and its break offer. */

import type { ClientTool } from "../../../../io/chat/tools/client-tools";
import type { ReadFootprint } from "../../../../io/window/geometry/footprint";
import { createLogger } from "../../../../logger";
import { createArtifactBridge } from "../../io/bridge/artifact-bridge";
import { createShowArtifactTool } from "../../io/show-artifact-tool";
import { createArtifactWindowController } from "../../io/window/artifact-window";
import { createArtifactChip } from "../../ui/chip/artifact-chip";
import { createArtifactOffer } from "../../ui/offer/artifact-offer";
import {
  type ArtifactAvoidTarget,
  artifactRectBesidePet,
  artifactRectInPlace,
} from "./artifact-placement";

type ArtifactOfferPorts = Omit<Parameters<typeof createArtifactOffer>[0], "show" | "log">;

export function wireArtifactWindow(deps: {
  presetId: string | null;
  name: () => string;
  chipMount: HTMLElement;
  openUrl(url: string): Promise<void>;
  avoid?: () => ArtifactAvoidTarget | null | Promise<ArtifactAvoidTarget | null>;
  away?: { get(): boolean; subscribe(cb: (hidden: boolean) => void): () => void };
  footprint?: ReadFootprint;
}): {
  tool: ClientTool;
  bindOffer(ports: ArtifactOfferPorts): void;
  clearHistory(): void;
  dispose(): void;
} {
  const log = createLogger("wire-artifact-window");
  const bridge = createArtifactBridge(undefined, { windowKind: "pet" });
  const controller = createArtifactWindowController({
    presetId: deps.presetId,
    name: deps.name,
    rect: (kind) => artifactRectBesidePet(kind, deps.avoid, deps.footprint),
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
  let offer: ReturnType<typeof createArtifactOffer> | null = null;
  const tool = createShowArtifactTool({
    show: (input) =>
      offer?.show(input) ?? Promise.resolve({ error: "the artifact offer is not ready" }),
    openOffered: (id) =>
      offer?.openOffered(id) ?? Promise.resolve({ error: "the artifact offer is not ready" }),
    offer: (input, turnId) =>
      offer?.offer(input, turnId) ?? { error: "the artifact offer is not ready" },
    refusal: (turnId) => offer?.refusal(turnId) ?? null,
  });

  return {
    tool,
    bindOffer(ports) {
      offer = createArtifactOffer({
        show: controller.show,
        turns: ports.turns,
        activeHours: ports.activeHours,
        voice: ports.voice,
        surfaces: ports.surfaces,
        log,
      });
    },
    clearHistory() {
      controller.clearHistory();
      offer?.reset();
    },
    dispose() {
      offState();
      chip.dispose();
      offer?.dispose();
      controller.dispose();
      bridge.dispose();
    },
  };
}
