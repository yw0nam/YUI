/** The fallback a React root shows after a render error: its title, one line, and the reload and copy actions. */

import "./root-fallback.css";
import type { ReactNode } from "react";
import { getLocale, t } from "../i18n";

/** The error as text; a value that cannot be printed reads "unprintable error". */
export function describe(error: unknown): string {
  try {
    return String(error);
  } catch {
    return "unprintable error";
  }
}

export function RootFallback({ title, head }: { title: string; head?: ReactNode }) {
  return (
    <div className="yui-root-fallback" lang={getLocale()}>
      {head}
      <div className="yui-root-fallback__body" role="alert">
        <p className="yui-root-fallback__title">{t(title)}</p>
        <p className="yui-root-fallback__line">{t("root_fallback.line")}</p>
        <div className="yui-root-fallback__actions">
          <button
            type="button"
            className="yui-root-fallback__reload"
            onClick={() => location.reload()}
          >
            {t("root_fallback.reload")}
          </button>
          <button type="button" className="yui-root-fallback__copy">
            {t("root_fallback.copy")}
          </button>
        </div>
      </div>
    </div>
  );
}
