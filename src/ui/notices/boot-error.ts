/**
 * Boot-failure notice — a static, dismissible error card shown when boot fails
 * (graphics, config, or VRM load) and the transparent window would otherwise stay blank.
 * Rendering only; no judgment or recovery logic lives here.
 */

import { createElement } from "react";
import { ConfigError } from "../../config/validators/shared";
import "./boot-error.css";
import { t } from "../i18n";
import { mountReactRoot } from "../react-root/mount-react-root";
import { BootErrorView } from "./boot-error-view";

export type BootErrorCause = "graphics";

export interface BootErrorContent {
  /** Localized headline. */
  title: string;
  /** Localized guidance for the failure class. */
  guidance: string;
  /** Raw failure specifics (config issues or the error's string form). */
  detail: string;
  /** Whether the card offers a reload action. */
  retry: boolean;
}

/** Graphics cause → graphics guidance with retry; ConfigError → config guidance; anything else → VRM guidance. */
export function bootErrorContent(err: unknown, cause?: BootErrorCause): BootErrorContent {
  if (cause === "graphics") {
    return {
      title: t("boot.error_title"),
      guidance: t("boot.error_graphics"),
      detail: String(err),
      retry: true,
    };
  }
  if (err instanceof ConfigError) {
    return {
      title: t("boot.error_title"),
      guidance: t("boot.error_config", { file: err.file }),
      detail: err.issues.join("; "),
      retry: false,
    };
  }
  return {
    title: t("boot.error_title"),
    guidance: t("boot.error_vrm"),
    detail: String(err),
    retry: false,
  };
}

/** Mounts the notice into `mount`; the dismiss button removes it. The registrar unmounts the card with its window. */
export function showBootError(
  mount: HTMLElement,
  err: unknown,
  register: (dispose: () => void) => void,
  cause?: BootErrorCause,
): HTMLElement {
  const el = document.createElement("div");
  el.className = "yui-boot-error";
  el.setAttribute("role", "alert");

  const view = mountReactRoot(
    el,
    createElement(BootErrorView, {
      content: bootErrorContent(err, cause),
      onDismiss: dispose,
    }),
    { name: "boot-error" },
  );

  function dispose(): void {
    view.unmount();
    el.remove();
  }

  mount.appendChild(el);
  register(dispose);
  return el;
}
