/** Shared types and limits for the read-only Artifact window and show_artifact tool. */

export const ARTIFACT_KINDS = ["markdown", "code", "text", "html"] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

/** Maximum UTF-8 byte length of an artifact's content (16 KiB). */
export const ARTIFACT_MAX_BYTES = 16_384;

export interface ArtifactLink {
  id: string;
  url: string;
}

export interface ArtifactPayload {
  id: string;
  title: string;
  kind: ArtifactKind;
  language?: string;
  content: string;
  shownAt: number;
  updated: boolean;
  version: number;
  generation: number;
  /** Her display name when she showed it. */
  name: string;
  links: ArtifactLink[];
}

export interface ShowArtifactInput {
  artifact_id?: string;
  title: string;
  kind: ArtifactKind;
  language?: string;
  content: string;
  open?: boolean;
}
