import type { UtteranceIdentity } from "../../../../contract";
import type { Logger } from "../../../../logger";
import type { Surfaces } from "../../../../ui/surfaces/surfaces";
import type { ShowArtifactInput } from "../../io/artifact-types";
import type { ArtifactShowResult } from "../../io/window/artifact-window";

export function createArtifactOffer(_deps: {
  show(input: ShowArtifactInput): Promise<ArtifactShowResult>;
  turns: {
    identity(turnId: string): UtteranceIdentity;
    isUnsolicited(turnId: string): boolean;
  };
  activeHours: {
    focusBreak(): { focusStartedAt: number } | null;
    isFocusOn(): boolean;
    subscribeRest(cb: () => void): () => void;
  };
  voice: {
    onUtteranceEnd(
      cb: (identity: UtteranceIdentity, ended: "complete" | "interrupted") => void,
    ): () => void;
  };
  surfaces: Pick<Surfaces, "showSpeechActions" | "hideSpeech">;
  log: Pick<Logger, "info" | "warn">;
}): {
  offer(input: ShowArtifactInput, turnId: string | undefined): { id: string } | { error: string };
  refusal(turnId: string | undefined): string | null;
  noteShown(id: string): void;
  reset(): void;
  dispose(): void;
} {
  void _deps;
  return {
    offer: () => ({ error: "stub" }),
    refusal: () => null,
    noteShown() {},
    reset() {},
    dispose() {},
  };
}
