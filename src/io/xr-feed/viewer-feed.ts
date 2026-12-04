/** Chooses whether a window's renderer publishes to the XR viewer feed. */
import { invoke } from "@tauri-apps/api/core";
import { createLogger } from "../../logger";
import type { Renderer } from "../../renderer";
import { isTauri } from "../../tauri-env";
import { createFeedPublisher } from "./publisher";
import { createRendererTee } from "./renderer-tee";

const log = createLogger("viewer-feed");

/** The main window's renderer wrapped in the feed tee; every other window keeps the plain renderer. */
export function teeMainRenderer(renderer: Renderer, boundId: string | null): Renderer {
  return boundId === null && isTauri()
    ? createRendererTee(renderer, createFeedPublisher({ invoke, log }))
    : renderer;
}
