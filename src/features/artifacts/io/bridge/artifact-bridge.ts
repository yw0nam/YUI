/** Scoped bus between a pet window and its zero-privilege Artifact window. */

import {
  type BridgeTransport,
  createBridgeCore,
  type WindowKind,
} from "../../../../io/bridge/core/bridge-core";
import { normalizeHttpsUrl } from "../artifact-links";
import {
  ARTIFACT_KINDS,
  type ArtifactKind,
  type ArtifactLink,
  type ArtifactPayload,
} from "../artifact-types";

export type { ArtifactPayload };

const CH_SHOW = "yui://artifact-show";
const CH_ENTER = "yui://artifact-enter";
const CH_CLOSE = "yui://artifact-close";
const CH_OP = "yui://artifact-op";

export type ArtifactOp =
  | { op: "ready" }
  | { op: "close"; generation: number }
  | { op: "presented"; generation: number; version: number }
  | { op: "open_link"; generation: number; version: number; linkId: string };

export interface ArtifactBridge {
  emitShow(target: string, payload: ArtifactPayload): void;
  onShow(cb: (payload: ArtifactPayload) => void): () => void;
  emitEnter(target: string, side: "left" | "right"): void;
  onEnter(cb: (side: "left" | "right") => void): () => void;
  emitClose(target: string, generation: number): void;
  onClose(cb: (generation: number) => void): () => void;
  emitOp(op: ArtifactOp): void;
  onOp(cb: (op: ArtifactOp) => void): () => void;
  listening(): Promise<void>;
  dispose(): void;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isNonNegInt = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0;

const isKind = (v: unknown): v is ArtifactKind =>
  (ARTIFACT_KINDS as readonly unknown[]).includes(v);

function readLinks(raw: unknown): ArtifactLink[] {
  if (!Array.isArray(raw)) return [];
  const out: ArtifactLink[] = [];
  for (const item of raw) {
    if (!isObject(item) || typeof item.id !== "string" || typeof item.url !== "string") continue;
    const url = normalizeHttpsUrl(item.url);
    if (item.id && url) out.push({ id: item.id, url });
  }
  return out;
}

function readPayload(raw: unknown): ArtifactPayload | null {
  if (!isObject(raw)) return null;
  if (
    typeof raw.id !== "string" ||
    typeof raw.title !== "string" ||
    !isKind(raw.kind) ||
    typeof raw.content !== "string" ||
    typeof raw.shownAt !== "number" ||
    typeof raw.updated !== "boolean" ||
    !isNonNegInt(raw.version) ||
    !isNonNegInt(raw.generation) ||
    typeof raw.name !== "string"
  ) {
    return null;
  }
  if (raw.language !== undefined && typeof raw.language !== "string") return null;
  return {
    id: raw.id,
    title: raw.title,
    kind: raw.kind,
    ...(raw.language !== undefined ? { language: raw.language } : {}),
    content: raw.content,
    shownAt: raw.shownAt,
    updated: raw.updated,
    version: raw.version,
    generation: raw.generation,
    name: raw.name,
    links: readLinks(raw.links),
  };
}

function readOp(raw: Record<string, unknown>): ArtifactOp | null {
  switch (raw.op) {
    case "ready":
      return { op: "ready" };
    case "close":
      return isNonNegInt(raw.generation) ? { op: "close", generation: raw.generation } : null;
    case "presented":
      return isNonNegInt(raw.generation) && isNonNegInt(raw.version)
        ? { op: "presented", generation: raw.generation, version: raw.version }
        : null;
    case "open_link":
      return isNonNegInt(raw.generation) &&
        isNonNegInt(raw.version) &&
        typeof raw.linkId === "string" &&
        raw.linkId !== ""
        ? {
            op: "open_link",
            generation: raw.generation,
            version: raw.version,
            linkId: raw.linkId,
          }
        : null;
    default:
      return null;
  }
}

export function createArtifactBridge(
  transport: BridgeTransport | undefined,
  opts: { windowKind: WindowKind; owner?: string },
): ArtifactBridge {
  const core = createBridgeCore(transport, opts.windowKind);
  return {
    emitShow(target, payload) {
      core.emitTo(target, CH_SHOW, payload);
    },
    onShow(cb) {
      return core.on<unknown>(
        CH_SHOW,
        (raw) => {
          const payload = readPayload(raw);
          if (payload) cb(payload);
        },
        { own: true },
      );
    },
    emitEnter(target, side) {
      core.emitTo(target, CH_ENTER, { side });
    },
    onEnter(cb) {
      return core.on<unknown>(
        CH_ENTER,
        (raw) => {
          if (isObject(raw) && (raw.side === "left" || raw.side === "right")) cb(raw.side);
        },
        { own: true },
      );
    },
    emitClose(target, generation) {
      core.emitTo(target, CH_CLOSE, { generation });
    },
    onClose(cb) {
      return core.on<unknown>(
        CH_CLOSE,
        (raw) => {
          if (isObject(raw) && isNonNegInt(raw.generation)) cb(raw.generation);
        },
        { own: true },
      );
    },
    emitOp(op) {
      if (opts.owner !== undefined) core.emitTo(opts.owner, CH_OP, op);
    },
    onOp(cb) {
      return core.on<unknown>(
        CH_OP,
        (raw) => {
          const op = isObject(raw) ? readOp(raw) : null;
          if (op) cb(op);
        },
        { scoped: true, own: true },
      );
    },
    listening: core.listening,
    dispose: core.dispose,
  };
}
