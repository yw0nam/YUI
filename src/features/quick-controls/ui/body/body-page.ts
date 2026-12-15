/** The Body page: its view, and what the panel's open redraws. */

import { createElement, type ReactNode } from "react";
import type { DominantHandSettingsStore } from "../../../../settings/avatar/dominant-hand-settings";
import { createPageRevision, type PageView, pageStack } from "../page-view";
import { BodyPageView } from "./body-page-view";
import { createRelationsPort, type RelationsDeps } from "./relations/relations-port";
import type { VrmSectionProps } from "./vrm/vrm-section";

export interface BodyPage extends PageView {
  /** Re-reads every source, the presets included, and drops an armed remove. */
  refresh(): void;
}

export function createBodyPage(
  deps: Omit<VrmSectionProps, "revision"> & {
    /** Optional Motions section rendered under VRM. */
    motionsSection?: () => ReactNode;
    /** The dominant hand row renders with it. */
    dominantHand?: DominantHandSettingsStore;
    /** The view reset section renders with it. */
    onResetView?: () => void;
    /** The relations section renders with it. */
    relations?: RelationsDeps;
  },
): BodyPage {
  const { motionsSection, dominantHand, relations, onResetView, ...vrm } = deps;
  const props = {
    vrm,
    motionsSection,
    dominantHand,
    relations: relations && createRelationsPort({ ...relations, log: deps.log }),
    onResetView,
    log: deps.log,
  };
  const revision = createPageRevision();
  return {
    view: () =>
      pageStack((n) => createElement(BodyPageView, { ...props, revision: n }), { revision }),
    refresh: revision.bump,
  };
}
