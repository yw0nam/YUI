/** Excluded apps: the active list with remove focus handoff, quick-pick open apps, and manual add. */

import { clsx } from "clsx";
import { type SyntheticEvent, useEffect, useRef, useState } from "react";
import { Row } from "../../../../../ui/controls/row/row";
import { Glyph } from "../../../../../ui/glyph/glyph";
import { CROSS_PATHS, ICON_ATTRS } from "../../../../../ui/glyph/glyph-markup";
import { t } from "../../../../../ui/i18n";
import { useSnapshot } from "../../../../../ui/use-snapshot/use-snapshot";
import { PLUS_GLYPH } from "../../glyphs";
import type { MotionPorts } from "../motion-ports";
import "./playful-section.css";

/** The excluded-apps store's cap. */
const MAX_APPS = 64;

export interface ExcludedAppsGroupProps {
  excludedApps: MotionPorts["excludedApps"];
  listOpenApps: MotionPorts["listOpenApps"];
  /** Moves when Settings opens; the open-app list is read again. */
  revision: number;
  /** Playful reactions off: the group dims but stays editable. */
  dimmed: boolean;
}

export function ExcludedAppsGroup({
  excludedApps,
  listOpenApps,
  revision,
  dimmed,
}: ExcludedAppsGroupProps) {
  const apps = useSnapshot(excludedApps.get, excludedApps.subscribe);
  const [draft, setDraft] = useState("");
  const [openApps, setOpenApps] = useState<readonly string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const removeButtons = useRef(new Map<string, HTMLButtonElement>());

  // biome-ignore lint/correctness/useExhaustiveDependencies: the page open re-reads the open apps.
  useEffect(() => {
    let active = true;
    listOpenApps().then(
      (names) => {
        if (active) setOpenApps(names);
      },
      () => {
        if (active) setOpenApps([]);
      },
    );
    return () => {
      active = false;
    };
  }, [listOpenApps, revision]);

  const excludedKeys = new Set(apps.map((app) => app.toLowerCase()));
  const picks = openApps.filter((app) => !excludedKeys.has(app.toLowerCase()));
  const atCap = apps.length >= MAX_APPS;

  function submit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    const app = draft.trim();
    if (!app) return;
    excludedApps.add(app);
    if (excludedApps.includes(app)) setDraft("");
    inputRef.current?.focus();
  }

  function addFromPick(app: string): void {
    excludedApps.add(app);
    inputRef.current?.focus();
  }

  function removeAt(index: number, app: string): void {
    excludedApps.remove(app);
    const remaining = excludedApps.get();
    if (remaining.length === 0) {
      inputRef.current?.focus();
      return;
    }
    const next = remaining[Math.min(index, remaining.length - 1)];
    removeButtons.current.get(next)?.focus();
  }

  return (
    <div className={clsx("yui-group", "yui-excluded-apps", dimmed && "is-dim")}>
      <Row label={t("playful.excluded_label")} sub={t("playful.excluded_sub")} />
      {apps.length === 0 ? (
        <p className="yui-excluded-apps__empty">{t("playful.excluded_empty")}</p>
      ) : (
        apps.map((app, index) => (
          <Row
            key={app}
            className="yui-row--action"
            label={<span className="yui-excluded-apps__name">{app}</span>}
          >
            <button
              ref={(node) => {
                if (node) removeButtons.current.set(app, node);
                else removeButtons.current.delete(app);
              }}
              type="button"
              className="yui-iconbtn"
              aria-label={t("playful.excluded_remove_aria", { app })}
              title={t("playful.excluded_remove_aria", { app })}
              onClick={() => removeAt(index, app)}
            >
              <Glyph attrs={ICON_ATTRS} paths={CROSS_PATHS} />
            </button>
          </Row>
        ))
      )}
      {picks.length > 0 ? (
        <div className="yui-stack">
          <span className="yui-row__label">{t("playful.excluded_open_label")}</span>
          <span className="yui-row__sub">{t("playful.excluded_open_sub")}</span>
          <div className="yui-excluded-apps__chips">
            {picks.map((app) => (
              <button
                key={app}
                type="button"
                className="yui-pill yui-excluded-apps__chip"
                disabled={atCap}
                onClick={() => addFromPick(app)}
              >
                {PLUS_GLYPH}
                <span>{app}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="yui-row">
        <form className="yui-excluded-apps__add-form" onSubmit={submit}>
          <div className="yui-input-wrap">
            <input
              ref={inputRef}
              type="text"
              className="yui-ep-input"
              placeholder={t("playful.excluded_placeholder")}
              aria-label={t("playful.excluded_input_aria")}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          </div>
          <button type="submit" className="yui-pill yui-pill--ok" disabled={atCap || !draft.trim()}>
            {t("playful.excluded_add")}
          </button>
        </form>
      </div>
    </div>
  );
}
