/**
 * Boot-failure notice — a static, dismissible error card shown when boot fails
 * (config or VRM load) and the transparent window would otherwise stay blank.
 * Rendering only; no judgment or recovery logic lives here.
 */

import { createElement } from "react";
import { ConfigError } from "../../config/validators/shared";
import "./boot-error.css";
import { t } from "../i18n";
import { mountReactRoot } from "../react-root/mount-react-root";
import { BootErrorView } from "./boot-error-view";

export interface BootErrorContent {
  /** Localized headline. */
  title: string;
  /** Localized guidance for the failure class. */
  guidance: string;
  /** Raw failure specifics (config issues or the error's string form). */
  detail: string;
}

/** ConfigError → config guidance naming the file; anything else → VRM guidance. */
export function bootErrorContent(err: unknown): BootErrorContent {
  if (err instanceof ConfigError) {
    return {
      title: t("boot.error_title"),
      guidance: t("boot.error_config", { file: err.file }),
      detail: err.issues.join("; "),
    };
  }
  return {
    title: t("boot.error_title"),
    guidance: t("boot.error_vrm"),
    detail: String(err),
  };
}

/** Mounts the notice into `mount`; the dismiss button removes it. A teardown registrar unmounts the card with its window. */
export function showBootError(
  mount: HTMLElement,
  err: unknown,
  register?: (dispose: () => void) => void,
): HTMLElement {
  const el = document.createElement("div");
  el.className = "yui-boot-error";
  el.setAttribute("role", "alert");

  let disposed = false;
  const view = mountReactRoot(
    el,
    createElement(BootErrorView, {
      content: bootErrorContent(err),
      onDismiss: () => dispose(),
    }),
    { name: "boot-error" },
  );

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    view.unmount();
    el.remove();
  }

  mount.appendChild(el);
  register?.(dispose);
  return el;
}
