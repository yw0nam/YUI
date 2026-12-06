/** Idle motion cluster — one collapsible group per closeness, per-clip on/off switches for the ambient idle pools on the Motion page. */
import "../express-motion/express-motion-section.css";
import { useState, useSyncExternalStore } from "react";
import type { Closeness } from "../../../../../contract";
import type { Logger } from "../../../../../logger";
import {
  enabledIdleVariants,
  type IdleVariantPool,
  idleCatalog,
} from "../../../../../settings/avatar/idle-motion-settings";
import { Switch } from "../../../../../ui/controls/switch";
import { SMALL_CHEVRON_SVG } from "../../../../../ui/glyph/glyph-markup";
import { t } from "../../../../../ui/i18n";
import type { MotionPorts } from "../motion-ports";

const GROUPS: readonly Closeness[] = ["closer", "neutral", "distant"];

/** Row label for a variant — its file stem, "/motions/idle_01.vrma" → "idle_01". */
export function idleMotionStem(path: string): string {
  const file = path.slice(path.lastIndexOf("/") + 1);
  return file.replace(/\.vrma$/, "");
}

type IdleMotionPort = NonNullable<MotionPorts["idleMotion"]>;

function ClipRow({
  path,
  baseline,
  enabled,
  settings,
  log,
}: {
  path: string;
  baseline: boolean;
  enabled: boolean;
  settings: IdleMotionPort["settings"];
  log: Logger;
}) {
  const stem = idleMotionStem(path);
  return (
    <div className="yui-row">
      <div className="yui-row__main">
        <span className="yui-row__label">{stem}</span>
        {baseline ? <span className="yui-row__sub">{t("idle_motion.always_on")}</span> : null}
      </div>
      <Switch
        checked={enabled}
        // The baseline is the missing-clip fallback target, so it stays on and non-interactive.
        disabled={baseline}
        label={stem}
        onCheckedChange={(next) => {
          settings.setEnabled(path, next);
          log.info("idle_motion_toggle", { variant: path, enabled: next });
        }}
      />
    </div>
  );
}

function ClosenessGroup({
  closeness,
  pool,
  disabled,
  open,
  onToggle,
  settings,
  log,
}: {
  closeness: Closeness;
  pool: IdleVariantPool;
  disabled: string[];
  open: boolean;
  onToggle(opened: boolean): void;
  settings: IdleMotionPort["settings"];
  log: Logger;
}) {
  const catalog = idleCatalog(pool, closeness);
  const enabled = enabledIdleVariants(pool, { disabled }, closeness);
  const paths = [pool.vrma_path, ...catalog.filter((path) => path !== pool.vrma_path)];
  return (
    <details
      className={open ? "yui-express__group is-open" : "yui-express__group"}
      open={open}
      onToggle={(e) => onToggle(e.currentTarget.open)}
    >
      <summary className="yui-express__toggle">
        <span
          className={open ? "yui-express__chev is-open" : "yui-express__chev"}
          // biome-ignore lint/security/noDangerouslySetInnerHtml: a static SVG constant
          dangerouslySetInnerHTML={{ __html: SMALL_CHEVRON_SVG }}
        />
        <span className="yui-express__name">{t(`idle_motion.group.${closeness}`)}</span>
        <span className="yui-express__count">
          {t("express_motion.count", { on: enabled.length, total: catalog.length })}
        </span>
      </summary>
      <div className="yui-express__rows">
        {paths.map((path) => (
          <ClipRow
            key={path}
            path={path}
            baseline={path === pool.vrma_path}
            enabled={enabled.includes(path)}
            settings={settings}
            log={log}
          />
        ))}
      </div>
    </details>
  );
}

export function IdleMotionSection({ settings, getPool, log }: IdleMotionPort & { log: Logger }) {
  const state = useSyncExternalStore(settings.subscribe, settings.current);
  // Only the open group renders open, so a search that opens another one closes this one.
  const [openGroup, setOpenGroup] = useState<Closeness | null>(null);
  // The catalog is read on each render and not subscribed: it loads once, before the next open.
  const pool = getPool();

  return (
    <div className="yui-sec yui-idle-motion" hidden={!pool}>
      <div className="yui-sec__head">
        <h2 className="yui-sec__title">{t("idle_motion.section")}</h2>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: the row group the panel's shared row CSS styles */}
      <div className="yui-group yui-express" role="group" aria-label={t("idle_motion.group_aria")}>
        {pool
          ? GROUPS.map((closeness) => (
              <ClosenessGroup
                key={closeness}
                closeness={closeness}
                pool={pool}
                disabled={state.disabled}
                open={openGroup === closeness}
                onToggle={(opened) =>
                  setOpenGroup((current) =>
                    opened ? closeness : current === closeness ? null : current,
                  )
                }
                settings={settings}
                log={log}
              />
            ))
          : null}
      </div>
    </div>
  );
}
