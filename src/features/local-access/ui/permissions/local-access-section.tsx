/** Settings › Permissions section listing active local file and command session grants. */

import type { ReactNode } from "react";
import type { LocalAccessClient } from "../../io/local-access-client";

export type LocalAccessGrantsPort = Pick<
  LocalAccessClient,
  "list" | "takeBack" | "takeBackAll" | "onSnapshot"
>;

export interface LocalAccessSectionProps {
  client: LocalAccessGrantsPort;
  presetName(presetId: string): string;
}

export function LocalAccessSection(_props: LocalAccessSectionProps): ReactNode {
  return null;
}

export function createLocalAccessSection(deps: LocalAccessSectionProps): () => ReactNode {
  return () => <LocalAccessSection client={deps.client} presetName={deps.presetName} />;
}
