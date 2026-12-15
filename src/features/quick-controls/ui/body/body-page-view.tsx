/** The Body page: the VRM section, the Motions section, the dominant hand row, the relations rows, the view reset. */

import type { ReactNode } from "react";
import type { Logger } from "../../../../logger";
import type { DominantHandSettingsStore } from "../../../../settings/avatar/dominant-hand-settings";
import { DominantHandRow } from "./hand/dominant-hand-row";
import { RelationsEditSection } from "./relations/relations-edit-section";
import type { RelationsPort } from "./relations/relations-port";
import { ViewpointRow } from "./viewpoint/viewpoint-row";
import { VrmSection, type VrmSectionProps } from "./vrm/vrm-section";

export interface BodyPageViewProps {
  vrm: Omit<VrmSectionProps, "revision">;
  /** Optional Motions section injected by the settings window. */
  motionsSection?: () => ReactNode;
  /** Absent where the dominant hand row is not rendered. */
  dominantHand?: DominantHandSettingsStore;
  /** Absent where the relations rows are not rendered. */
  relations?: RelationsPort;
  /** Absent where the view reset is not rendered. */
  onResetView?(): void;
  log: Logger;
  /** Moves on each open; every source is read again. */
  revision: number;
}

export function BodyPageView({
  vrm,
  motionsSection,
  dominantHand,
  relations,
  onResetView,
  log,
  revision,
}: BodyPageViewProps) {
  return (
    <>
      <VrmSection {...vrm} revision={revision} />
      {motionsSection?.()}
      {dominantHand && <DominantHandRow dominantHand={dominantHand} log={log} />}
      {relations && <RelationsEditSection {...relations} />}
      {onResetView && <ViewpointRow onReset={onResetView} log={log} />}
    </>
  );
}
