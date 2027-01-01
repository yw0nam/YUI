/** The screen source radiogroup: "Window you're using", then each display, or the notice that says why there is none. */

import {
  type KeyboardEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import "./monitor-list.css";
import type { createScreenshotSettings } from "../../../../../settings/capture/screenshot-settings";
import { Button } from "../../../../../ui/controls/button/button";
import { t } from "../../../../../ui/i18n";
import type { MonitorLoad } from "./monitor-load";

type ScreenshotSettingsStore = ReturnType<typeof createScreenshotSettings>;

export interface MonitorListProps {
  settings: ScreenshotSettingsStore;
  monitors: MonitorLoad;
}

export function MonitorList({ settings, monitors }: MonitorListProps) {
  const { displays, frontWindowSupported } = useSyncExternalStore(
    monitors.subscribe,
    monitors.state,
  );
  const source = useSyncExternalStore(settings.subscribe, () => settings.current().source);
  const frontNameId = useId();
  const frontDescId = useId();
  const groupRef = useRef<HTMLDivElement>(null);
  const retryBtnRef = useRef<HTMLButtonElement>(null);
  const [retryFocus, setRetryFocus] = useState(false);

  useLayoutEffect(() => {
    if (!retryFocus || displays.kind === "loading") return;
    setRetryFocus(false);
    // Focus falls to body when the retry link unmounts; leave it alone if the user moved on.
    const active = document.activeElement;
    if (active && active !== document.body && active !== retryBtnRef.current) return;
    const group = groupRef.current;
    const target =
      group?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]') ??
      group?.closest("details")?.querySelector<HTMLElement>("summary");
    target?.focus();
  }, [retryFocus, displays.kind]);

  function retry(): void {
    setRetryFocus(true);
    void monitors.load();
  }

  function selectRadio(radio: HTMLButtonElement): void {
    if (radio.getAttribute("aria-disabled") === "true") return;
    const key = radio.dataset.source;
    if (key === "front_window") {
      settings.setSource({ kind: "front_window" });
      return;
    }
    if (displays.kind !== "list") return;
    const index = Number(key);
    const mon = displays.monitors.find((item) => item.index === index);
    if (!mon) return;
    const name = t("screenshot.display", { n: mon.index + 1 });
    settings.setSource({ kind: "monitor", index: mon.index, label: mon.label ?? name });
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowRight" &&
      event.key !== "ArrowUp" &&
      event.key !== "ArrowLeft"
    ) {
      return;
    }
    const radios = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    const current = event.target instanceof HTMLButtonElement ? radios.indexOf(event.target) : -1;
    if (current === -1 || radios.length === 0) return;
    event.preventDefault();
    const delta = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1;
    const next = radios[(current + delta + radios.length) % radios.length];
    next.focus();
    selectRadio(next);
  }

  return (
    <>
      <div
        ref={groupRef}
        className="yui-monitors"
        role="radiogroup"
        aria-label={t("screenshot.source_aria")}
        onKeyDown={onKeyDown}
      >
        {/* biome-ignore lint/a11y/useSemanticElements: a button row styled by the shared radio-row CSS */}
        <button
          className="yui-mon yui-mon--multiline"
          type="button"
          role="radio"
          data-source="front_window"
          aria-checked={frontWindowSupported && source.kind === "front_window"}
          aria-disabled={frontWindowSupported ? undefined : "true"}
          aria-labelledby={frontNameId}
          aria-describedby={frontDescId}
          onClick={() => {
            if (frontWindowSupported) settings.setSource({ kind: "front_window" });
          }}
        >
          <span className="yui-mon__tick" aria-hidden="true" />
          <span className="yui-mon__stack">
            <span className="yui-mon__name" id={frontNameId}>
              {t("screenshot.window_using")}
            </span>
            <span className="yui-mon__reason" id={frontDescId}>
              {t(
                frontWindowSupported
                  ? "screenshot.window_using_help"
                  : "screenshot.window_using_unsupported",
              )}
            </span>
          </span>
        </button>
        {displays.kind === "list"
          ? displays.monitors.map((mon) => {
              const name = t("screenshot.display", { n: mon.index + 1 });
              return (
                // biome-ignore lint/a11y/useSemanticElements: a button row styled by the shared radio-row CSS
                <button
                  key={mon.index}
                  className="yui-mon"
                  type="button"
                  role="radio"
                  data-source={String(mon.index)}
                  aria-checked={source.kind === "monitor" && source.index === mon.index}
                  onClick={() =>
                    settings.setSource({
                      kind: "monitor",
                      index: mon.index,
                      label: mon.label ?? name,
                    })
                  }
                >
                  <span className="yui-mon__tick" aria-hidden="true" />
                  <span className="yui-mon__body">
                    <span className="yui-mon__name">{name}</span>
                    {mon.width !== undefined && mon.height !== undefined && (
                      <span className="yui-mon__meta">{`${mon.width} × ${mon.height}`}</span>
                    )}
                  </span>
                  {mon.primary && (
                    <span className="yui-mon__badge">{t("screenshot.monitor_primary")}</span>
                  )}
                </button>
              );
            })
          : source.kind === "monitor" && (
              // biome-ignore lint/a11y/useSemanticElements: a button row styled by the shared radio-row CSS
              <button
                className="yui-mon"
                type="button"
                role="radio"
                data-source={String(source.index)}
                aria-checked="true"
                onClick={() => settings.setSource(source)}
              >
                <span className="yui-mon__tick" aria-hidden="true" />
                <span className="yui-mon__body">
                  <span className="yui-mon__name">
                    {t("screenshot.display", { n: source.index + 1 })}
                  </span>
                </span>
              </button>
            )}
      </div>
      {displays.kind === "loading" && (
        <p className="yui-mon__empty" role="status">
          {t("screenshot.monitors_loading")}
        </p>
      )}
      {displays.kind === "empty" && (
        <p className="yui-mon__empty" role="status">
          {t("screenshot.monitors_empty")}
        </p>
      )}
      {displays.kind === "error" && (
        <div className="yui-mon__error-row">
          <p className="yui-mon__error" role="status">
            {t("screenshot.monitors_error")}
          </p>
          <Button ref={retryBtnRef} variant="link" onClick={retry}>
            {t("screenshot.monitors_retry")}
          </Button>
        </div>
      )}
    </>
  );
}
