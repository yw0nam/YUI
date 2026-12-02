/** The fallback a React root shows after a render error: its title, one line, and the reload and copy actions. */

import "./root-fallback.css";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { getLocale, t } from "../i18n";
import { copyText } from "../quick-controls/connection/agent/copy-text";

/** How long the copy button reads Copied. */
const COPIED_MS = 2000;

/** The error as text; a value that cannot be printed reads "unprintable error". */
export function describe(error: unknown): string {
  try {
    return String(error);
  } catch {
    return "unprintable error";
  }
}

/** The error's line, then its stack when it has one. */
function errorText(error: unknown): string {
  const line = describe(error);
  return error instanceof Error && typeof error.stack === "string"
    ? `${line}\n${error.stack}`
    : line;
}

export interface RootFallbackProps {
  error: unknown;
  title: string;
  head?: ReactNode;
}

export function RootFallback({ error, title, head }: RootFallbackProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy(): Promise<void> {
    if (!(await copyText(errorText(error)))) return;
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  }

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
          <button
            type="button"
            className="yui-root-fallback__copy"
            data-copied={copied || undefined}
            onClick={copy}
          >
            {copied ? t("root_fallback.copied") : t("root_fallback.copy")}
          </button>
        </div>
      </div>
    </div>
  );
}
