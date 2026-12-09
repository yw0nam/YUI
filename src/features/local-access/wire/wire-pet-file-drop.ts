/** Pet-window native file drop: the drop cue, the held pills, and the send gate that activates them. */

import type { ActivateDroppedResult, DroppedItem } from "../../../contract";
import type { SubscribeFileDrop } from "../../../io/window/file-drop/file-drop";
import { createLogger } from "../../../logger";
import { t } from "../../../ui/i18n";
import type { RoutedSurfaces } from "../../../ui/surfaces/surfaces-router";
import type { DropCue } from "../ui/drop-cue/drop-cue";

/** The most dropped items the character window holds at once. */
const MAX_PILLS = 8;

const log = createLogger("wire-pet-file-drop");

/** The composer calls the drop wire drives. */
export type PetFileDropSurfaces = Pick<
  RoutedSurfaces,
  "summonInput" | "setFilePills" | "onFileRemove" | "showInputError" | "setSubmitGate"
>;

/** The local access commands the drop wire runs. */
export interface PetFileDropClient {
  takeDropped(presetId: string): Promise<DroppedItem[]>;
  activateDropped(presetId: string, tokens: string[]): Promise<ActivateDroppedResult>;
  discardDropped(tokens: string[]): Promise<void>;
}

export interface WirePetFileDropDeps {
  subscribeFileDrop: SubscribeFileDrop;
  client: PetFileDropClient;
  surfaces: PetFileDropSurfaces;
  /** The preset current when a drop or a send happens, so main follows preset switches. */
  presetIdForWindow: () => string;
  /** Mounted over the stage, which is the cue's positioned host. */
  cue: Pick<DropCue, "show" | "hide" | "dispose">;
  unifiedShown: { get(): boolean; subscribe(cb: (shown: boolean) => void): () => void };
  setUnifiedEnabled(enabled: boolean): void;
  /** The stop sources the user can press: the composer's and the unified window's. */
  stopSources: ReadonlyArray<(cb: () => void) => (() => void) | undefined>;
  onSessionReset(cb: (presetId: string) => void): () => void;
}

export function wirePetFileDrop({
  subscribeFileDrop,
  client,
  surfaces,
  presetIdForWindow,
  cue,
  unifiedShown,
  setUnifiedEnabled,
  stopSources,
  onSessionReset,
}: WirePetFileDropDeps): { dispose(): void } {
  let disposed = false;
  let unlisten: (() => void) | undefined;
  let pills: DroppedItem[] = [];
  // Bumped when a stop, Start fresh or the unified window invalidates an unsent token.
  let lifecycle = 0;

  const redraw = (): void => surfaces.setFilePills(pills);

  const discard = (tokens: string[]): void => {
    if (tokens.length === 0) return;
    void client
      .discardDropped(tokens)
      .catch((error) => log.warn("discard_failed", { error: String(error) }));
  };

  const clear = (discardTokens: boolean): void => {
    lifecycle += 1;
    const dropped = pills;
    pills = [];
    redraw();
    if (discardTokens) discard(dropped.map((item) => item.token));
  };

  async function handleDrop(): Promise<void> {
    const generation = lifecycle;
    const batch = await client.takeDropped(presetIdForWindow());
    if (batch.length === 0) return;
    // The window closed while the take waited: its tokens are no longer wanted.
    if (disposed) {
      discard(batch.map((item) => item.token));
      return;
    }
    // A stop or Start fresh while the take waited: the batch is no longer wanted.
    if (generation !== lifecycle) {
      discard(batch.map((item) => item.token));
      return;
    }
    if (unifiedShown.get()) {
      discard(batch.map((item) => item.token));
      surfaces.showInputError(t("local_access.unified_refused"), {
        label: t("local_access.unified_off"),
        onClick: () => setUnifiedEnabled(false),
      });
      return;
    }
    if (pills.length + batch.length > MAX_PILLS) {
      discard(batch.map((item) => item.token));
      surfaces.summonInput();
      surfaces.showInputError(
        t("local_access.cap_error", { dropped: batch.length, max: MAX_PILLS }),
        { label: t("local_access.cap_dismiss"), onClick: () => {} },
      );
      return;
    }
    pills = [...pills, ...batch];
    redraw();
    surfaces.summonInput();
  }

  void subscribeFileDrop((event) => {
    if (disposed) return;
    if (event.type === "enter") {
      cue.show();
      return;
    }
    cue.hide();
    if (event.type === "drop") {
      void handleDrop().catch((error) => log.warn("drop_failed", { error: String(error) }));
    }
  }).then(
    (stop) => {
      if (disposed) stop();
      else unlisten = stop;
    },
    (error) => log.warn("subscribe_failed", { error: String(error) }),
  );

  surfaces.onFileRemove((token) => {
    if (disposed) return;
    pills = pills.filter((item) => item.token !== token);
    redraw();
    discard([token]);
  });

  surfaces.setSubmitGate(() => {
    if (pills.length === 0) return null;
    const submitted = pills;
    const generation = lifecycle;
    // The send takes its pills now, so a × cannot race the activation.
    pills = [];
    redraw();
    return client
      .activateDropped(
        presetIdForWindow(),
        submitted.map((item) => item.token),
      )
      .then(
        (result) => {
          if (lifecycle !== generation) {
            // A stop, Start fresh or the unified window dropped what it could while the activation ran.
            if (result.outcome === "unknown") {
              const valid = submitted.filter((item) => !result.tokens.includes(item.token));
              discard(valid.map((item) => item.token));
            }
            return result.outcome === "attached"
              ? { ok: true as const, files: result.files }
              : { ok: false as const, message: t("local_access.activate_failed") };
          }
          if (result.outcome === "attached") {
            return { ok: true as const, files: result.files };
          }
          // Rust changed nothing, so its pills come back ahead of any pill dropped meanwhile.
          const valid = submitted.filter((item) => !result.tokens.includes(item.token));
          pills = [...valid, ...pills];
          redraw();
          return { ok: false as const, message: t("local_access.activate_failed") };
        },
        (error) => {
          if (lifecycle === generation) {
            pills = [...submitted, ...pills];
            redraw();
          } else {
            discard(submitted.map((item) => item.token));
          }
          throw error;
        },
      );
  });

  const offStops = stopSources.map((subscribe) =>
    subscribe(() => {
      if (!disposed) clear(true);
    }),
  );
  const offReset = onSessionReset((presetId) => {
    if (presetId !== presetIdForWindow()) return;
    // Rust's clear_preset already dropped the preset's unsent tokens.
    clear(false);
  });
  const offShown = unifiedShown.subscribe((shown) => {
    if (shown) clear(true);
  });

  return {
    dispose() {
      disposed = true;
      unlisten?.();
      unlisten = undefined;
      for (const off of offStops) off?.();
      offReset();
      offShown();
      surfaces.setSubmitGate(null);
      cue.dispose();
    },
  };
}
