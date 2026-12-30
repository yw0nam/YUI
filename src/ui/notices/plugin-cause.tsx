/** Known plugin failure: translated cause sentence with an inline Details toggle revealing the host's English text. */

import "./plugin-cause.css";
import { type ReactNode, useId, useState } from "react";
import type { PluginErrorCode } from "../../io/mcp-host/mcp-host";
import { Button } from "../controls/button/button";
import { copyText } from "../copy-text/copy-text";
import { t } from "../i18n";
import { pluginErrorText } from "./plugin-error";

interface PluginCauseProps {
  code: PluginErrorCode;
  place: "settings" | "ask";
  detail: string;
  tail?: ReactNode;
}

export function PluginCause({ code, place, detail, tail }: PluginCauseProps) {
  const [open, setOpen] = useState(false);
  const [copy, setCopy] = useState<{ detail: string; key: string } | null>(null);
  const panelId = useId();
  const copyKey = copy?.detail === detail ? copy.key : "ask_window.copy_error";

  return (
    <>
      <p className="yui-plugin-cause__line">
        <span role="alert">{pluginErrorText(code, place)}</span>{" "}
        <Button
          variant="link"
          className="yui-plugin-cause__toggle"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((was) => !was)}
        >
          {t("plugins.details")}
        </Button>
      </p>
      {tail}
      {open ? (
        <div className="yui-plugin-cause__detail" id={panelId}>
          <pre className="yui-plugin-cause__raw">{detail}</pre>
          {place === "settings" ? (
            <Button
              variant="link"
              className="yui-plugin-cause__copy"
              onClick={async () => {
                const ok = await copyText(detail);
                setCopy({ detail, key: ok ? "ask_window.copied" : "ask_window.copy_failed" });
              }}
            >
              {t(copyKey)}
            </Button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
