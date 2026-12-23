/** Excluded apps: the active list with remove focus handoff, quick-pick open apps, and manual add. */

import { clsx } from "clsx";
import { type SyntheticEvent, useEffect, useRef, useState } from "react";
import { Button } from "../../../../ui/controls/button/button";
import { Row } from "../../../../ui/controls/row/row";
import { Glyph } from "../../../../ui/glyph/glyph";
import { CROSS_PATHS, ICON_ATTRS } from "../../../../ui/glyph/glyph-markup";
import { t } from "../../../../ui/i18n";
import { useSnapshot } from "../../../../ui/use-snapshot/use-snapshot";
import { PLUS_GLYPH } from "../glyphs";
import "./excluded-apps.css";

/** The excluded-apps list the group reads, adds to and removes from. */
export interface ExcludedAppsPort {
  get(): string[];
  subscribe(cb: () => void): () => void;
  add(app: string): void;
  remove(app: string): void;
  includes(app: string): boolean;
  isFull(): boolean;
}

export interface ExcludedAppsGroupProps {
  excludedApps: ExcludedAppsPort;
  /** Names of the open apps for the quick picks; [] when none can be read. */
  listOpenApps: () => Promise<readonly string[]>;
  /** Moves when Settings opens; the open-app list is read again. */
  revision: number;
  /** A second sentence under the label. */
  hint?: string;
  /** Playful reactions off: the group dims but stays editable. */
  dimmed: boolean;
}

export function ExcludedAppsGroup({
  excludedApps,
  listOpenApps,
  revision,
  hint,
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
  const atCap = excludedApps.isFull();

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
      <Row
        label={t("excluded_apps.label")}
        sub={hint ? `${t("excluded_apps.sub")} ${hint}` : t("excluded_apps.sub")}
      />
      {apps.length === 0 ? (
        <p className="yui-excluded-apps__empty">{t("excluded_apps.empty")}</p>
      ) : (
        apps.map((app, index) => (
          <Row
            key={app}
            className="yui-row--action"
            label={<span className="yui-excluded-apps__name">{app}</span>}
          >
            <Button
              ref={(node) => {
                if (node) removeButtons.current.set(app, node);
                else removeButtons.current.delete(app);
              }}
              variant="quiet"
              iconOnly
              aria-label={t("excluded_apps.remove_aria", { app })}
              title={t("excluded_apps.remove_aria", { app })}
              onClick={() => removeAt(index, app)}
            >
              <Glyph attrs={ICON_ATTRS} paths={CROSS_PATHS} />
            </Button>
          </Row>
        ))
      )}
      {picks.length > 0 ? (
        <div className="yui-stack">
          <span className="yui-row__label">{t("excluded_apps.open_label")}</span>
          <span className="yui-row__sub">{t("excluded_apps.open_sub")}</span>
          <div className="yui-excluded-apps__chips">
            {picks.map((app) => (
              <button
                key={app}
                type="button"
                className="yui-excluded-apps__chip"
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
              placeholder={t("excluded_apps.placeholder")}
              aria-label={t("excluded_apps.input_aria")}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          </div>
          <Button variant="primary" size="sm" type="submit" disabled={atCap || !draft.trim()}>
            {t("excluded_apps.add")}
          </Button>
        </form>
      </div>
    </div>
  );
}
