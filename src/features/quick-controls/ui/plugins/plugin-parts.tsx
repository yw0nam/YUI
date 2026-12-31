/** Markup pieces the plugin rows and the catalog share. */

import { clsx } from "clsx";
import {
  createContext,
  type ReactNode,
  type Ref,
  type RefObject,
  useContext,
  useState,
} from "react";
import type { PluginErrorCode, PluginHostPlugin } from "../../../../io/mcp-host/mcp-host";
import { readPresetEntry } from "../../../../settings/preset/active-preset";
import { Glyph } from "../../../../ui/glyph/glyph";
import { BOLD_ICON_ATTRS, CHEVRON_PATHS, PLUS_PATHS } from "../../../../ui/glyph/glyph-markup";
import { Icon } from "../../../../ui/glyph/icon/icon";
import { t } from "../../../../ui/i18n";
import { PluginCause } from "../../../../ui/notices/plugin-cause";
import { SOURCES } from "./plugin-sources";

export const CHEV_ICON = (
  <Glyph attrs={{ className: "yui-plg-chev", ...BOLD_ICON_ATTRS }} paths={CHEVRON_PATHS} />
);

export const SHIELD_ICON = <Icon name="shield" size={18} />;

export const PLUS_ICON = <Glyph attrs={BOLD_ICON_ATTRS} paths={PLUS_PATHS} />;

const SOURCE_ICONS: Record<PluginHostPlugin["source"], ReactNode> = {
  official: <Icon name="seal" size={18} />,
  community: <Icon name="people" size={18} />,
  local: <Icon name="folder" size={18} />,
  agent: <Icon name="agent" size={18} />,
};

const WARNING_ICONS: Partial<Record<PluginHostPlugin["source"], ReactNode>> = {
  community: <Icon name="warn" size={18} />,
  local: <Icon name="folder" size={18} />,
};

export function Spinner() {
  return <span className="yui-plg-spin" aria-hidden="true" />;
}

/** Where a plugin comes from; an agent plugin names the character whose agent added it. */
export function sourceText({
  source,
  addedBy,
}: Pick<PluginHostPlugin, "source" | "addedBy">): string {
  const name = source === "agent" && addedBy ? readPresetEntry(addedBy)?.name : undefined;
  return name ? t("plugins.added_by", { name }) : t(`plugins.source_${source}`);
}

export function Badge({ source, addedBy }: Pick<PluginHostPlugin, "source" | "addedBy">) {
  return (
    <span className="yui-plg-badge">
      {SOURCE_ICONS[source]}
      {sourceText({ source, addedBy })}
    </span>
  );
}

/** Step 1's warning under the shield line, when the source carries one. */
export function SourceWarning({ source }: { source: PluginHostPlugin["source"] }) {
  const warning = SOURCES[source].warning;
  if (!warning) return null;
  return (
    <p className={warning.strong ? "yui-plg-warn yui-plg-warn--strong" : "yui-plg-warn"}>
      {WARNING_ICONS[source]}
      <span>{t(warning.key)}</span>
    </p>
  );
}

export function Version({ version }: { version: string | null }) {
  return version ? <span className="yui-plg-ver">{t("plugins.version", { version })}</span> : null;
}

/** An inline error line: a known cause sentence with Details, or YUI's lead and the host's string as sent. */
export function ErrLine({
  lead,
  message,
  code,
  tail,
}: {
  lead: string;
  message: string | null;
  code?: PluginErrorCode;
  tail?: ReactNode;
}) {
  if (code) {
    return (
      <div className="yui-plg-err yui-plg-err--cause">
        <Icon name="warn" size={18} />
        <PluginCause code={code} place="settings" detail={message ?? ""} tail={tail} />
      </div>
    );
  }
  return (
    <p className="yui-plg-err" role="alert">
      <Icon name="warn" size={18} />
      <span className="yui-plg-err__text">
        {lead}
        {message ? ` ${message}` : ""}
      </span>
      {tail}
    </p>
  );
}

/** A translated line with `node` where its `{name}` placeholder sits. */
export function withSlot(
  key: string,
  name: string,
  node: ReactNode,
  vars: Record<string, string | number> = {},
): ReactNode {
  const [before, after = ""] = t(key, vars).split(`{${name}}`);
  return (
    <>
      {before}
      {node}
      {after}
    </>
  );
}

/** Set after the page's first commit; a block that mounts later reads it to fade in. */
const EnterOnMount = createContext<RefObject<boolean>>({ current: false });

export function KeyedEnterProvider({
  animate,
  children,
}: {
  animate: RefObject<boolean>;
  children: ReactNode;
}) {
  return <EnterOnMount.Provider value={animate}>{children}</EnterOnMount.Provider>;
}

/** One block of the page, faded in when it mounts after the page's first commit. */
export function KeyedBlock({
  className,
  ref,
  children,
  ...rest
}: {
  className?: string;
  "data-pid"?: string;
  role?: string;
  "aria-label"?: string;
  ref?: Ref<HTMLDivElement>;
  children?: ReactNode;
}) {
  const animate = useContext(EnterOnMount);
  const [enter] = useState(() => animate.current);
  return (
    <div ref={ref} className={clsx(className, enter && "yui-keyed-enter")} {...rest}>
      {children}
    </div>
  );
}
