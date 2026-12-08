/** Settings › Permissions section listing active session folder access. */

import type { ReactNode } from "react";
import type { LocalAccessSnapshot } from "../../../../contract";
import type { SnapshotFeed } from "../../../../io/snapshot-feed/snapshot-feed";

export interface FolderAccessPort
  extends Pick<SnapshotFeed<LocalAccessSnapshot>, "snapshot" | "subscribe"> {
  takeBack(id: string): Promise<void>;
  takeBackAll(): Promise<void>;
}

export interface LocalAccessSectionProps {
  client: FolderAccessPort;
  presetName(presetId: string): string;
}

export function LocalAccessSection(_props: LocalAccessSectionProps): ReactNode {
  return <div className="yui-sec" />;
}

export function createLocalAccessSection(deps: LocalAccessSectionProps): () => ReactNode {
  return () => <LocalAccessSection client={deps.client} presetName={deps.presetName} />;
}
