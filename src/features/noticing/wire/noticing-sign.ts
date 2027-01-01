/** The notebook above her head and its menu: what both tell now, and what their picks do. */

import type { ActivityClient, ActivityStatus } from "../../../io/activity/activity-client";
import { type ForgetSpan, forget } from "../../../io/activity/forget";
import type { MenuRows } from "../../../io/bridge/settings-bridge";
import { createDecisionCheck } from "../../../io/decision/decision-check";
import { createLogger } from "../../../logger";
import { DECISION_PROVIDER_INFO } from "../../../settings/noticing/decision-providers";
import { noticingTiming } from "../../../settings/noticing/noticing-timing-settings";
import type { SettingsFocus, SettingsTab } from "../../../settings/panels/settings-tabs";
import type { SettingsStores } from "../../../settings/settings-stores";
import type { NoticingTellSource } from "../../../ui/chips/noticing-tell";
import { t } from "../../../ui/i18n";
import { NOTICING_FOCUS, NOTICING_KEY_FOCUS, NOTICING_PAGE } from "../ui/noticing-page";
import { forgetText, type SignMenuInput, signMenu } from "../ui/sign-menu";
import { readTrouble, type Trouble } from "../ui/trouble";

export interface AgentConnected {
  get(): boolean;
  subscribe(cb: () => void): () => void;
}

export interface NoticingSignDeps {
  settings: Pick<
    SettingsStores,
    | "noticingSettings"
    | "noticingTimingSettings"
    | "decisionHealthSettings"
    | "excludedAppsSettings"
    | "decisionKeySettings"
  >;
  activity: Pick<ActivityClient, "onStatus" | "deleteSince" | "deleteAll">;
  /** Whether noticing stands in for the screen changes now. */
  takesOver(): boolean;
  /** Whether the character's agent can write her lines now. */
  agentConnected: AgentConnected;
  /** The app last in front that is not YUI. */
  frontApp(): string | undefined;
  openSettings(page: SettingsTab, focus?: SettingsFocus): void;
  getFetch?: () => Promise<typeof globalThis.fetch | undefined>;
  /** Opens the macOS Screen Recording pane; absent where there is none. */
  openScreenSettings?: () => void;
  openUrl(url: string): Promise<void>;
  register: (dispose: () => void) => void;
}

export interface NoticingSign {
  /** The menu's side of a pet window's opener. */
  menu: {
    read(): MenuRows;
    pick(id: string): void | Promise<void>;
    subscribe(cb: () => void): () => void;
    anchor(): { head: number; chest: { x: number; y: number } };
    opened(): void;
    closed(): void;
  };
  /** The status label's notebook, whose press runs `openMenu`. */
  tell(openMenu: () => void): NoticingTellSource;
}

/** The longest delay a timer takes. */
const MAX_TIMER_MS = 2 ** 31 - 1;
const log = createLogger("noticing-sign");

export function createNoticingSign(deps: NoticingSignDeps): NoticingSign {
  const { activity, register } = deps;
  const {
    noticingSettings,
    noticingTimingSettings,
    decisionHealthSettings,
    excludedAppsSettings,
    decisionKeySettings,
  } = deps.settings;
  const check = createDecisionCheck({
    settings: noticingSettings,
    keys: decisionKeySettings,
    health: decisionHealthSettings,
    timeoutMs: () => noticingTiming(noticingTimingSettings.get()).response_timeout_ms,
    getFetch: deps.getFetch,
  });
  const listeners = new Set<() => void>();
  let titlesReadable = true;
  let recordFailed = false;
  let menuOpen = false;
  let anchor = { head: 0, chest: { x: 0, y: 0 } };
  let app: string | undefined;
  let forgetState: SignMenuInput["forget"] = "idle";
  let announcement = "";
  let quotaTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  const changed = (): void => {
    for (const cb of listeners) cb();
  };
  const subscribe = (cb: () => void): (() => void) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  };

  const trouble = (): Trouble | null =>
    readTrouble({
      settings: noticingSettings.get(),
      health: decisionHealthSettings.get(),
      titlesReadable,
      recordOn: !recordFailed,
      agentConnected: deps.agentConnected.get(),
      now: Date.now(),
    });

  const heardStatus = ({ titles_readable, failed }: ActivityStatus): void => {
    if (disposed || (titles_readable === titlesReadable && failed === recordFailed)) return;
    titlesReadable = titles_readable;
    recordFailed = failed;
    changed();
  };

  /** A used-up day ends by the clock, with no store change to redraw on. */
  function awaitQuota(): void {
    clearTimeout(quotaTimer);
    const { kind, resetsAt, usedUpAt } = decisionHealthSettings.get();
    if (kind !== "used_up") return;
    let at: number | undefined;
    if (resetsAt !== undefined) at = Date.parse(resetsAt);
    else if (usedUpAt !== undefined) {
      const day = new Date(usedUpAt);
      day.setHours(24, 0, 0, 0);
      at = day.getTime();
    }
    if (at === undefined) return;
    const left = at - Date.now();
    if (left > 0) {
      quotaTimer = setTimeout(
        () => {
          awaitQuota();
          changed();
        },
        Math.min(left, MAX_TIMER_MS),
      );
    }
  }

  async function remove(span: ForgetSpan): Promise<void> {
    if (forgetState === "deleting") return;
    forgetState = "deleting";
    announcement = "";
    changed();
    try {
      await forget(span, activity, log);
      forgetState = span;
    } catch {
      forgetState = "failed";
    }
    announcement = forgetText(forgetState) ?? "";
    changed();
  }

  async function fix(): Promise<void> {
    if (trouble()?.kind === "unreachable") {
      await check.check(noticingSettings.get().provider);
      const after = trouble()?.kind;
      if (after !== "refused" && after !== "used_up") return;
    }
    const kind = trouble()?.kind;
    if (kind === "agent") deps.openSettings("connection");
    else if (kind === "titles") deps.openScreenSettings?.();
    else if (kind === "used_up" && noticingSettings.get().provider === "alibaba")
      deps
        .openUrl(DECISION_PROVIDER_INFO.alibaba.keyUrl)
        .catch((err) => log.warn("open_url_failed", { error: String(err) }));
    else if (kind !== undefined && kind !== "unreachable" && kind !== "record")
      deps.openSettings(NOTICING_PAGE, NOTICING_KEY_FOCUS);
  }

  function togglePause(): void {
    const paused = !noticingSettings.get().paused;
    announcement = t(paused ? "noticing.sign_paused" : "noticing.sign_on");
    noticingSettings.setPaused(paused);
  }

  function toggleApp(): void {
    if (app === undefined) return;
    const out = excludedAppsSettings.includes(app);
    announcement = t(out ? "noticing.app_included" : "noticing.app_excluded", { app });
    if (out) excludedAppsSettings.remove(app);
    else excludedAppsSettings.add(app);
    // A full list takes no more apps.
    if (excludedAppsSettings.includes(app) === out) announcement = "";
  }

  const offs = [
    deps.agentConnected.subscribe(changed),
    noticingSettings.subscribe(changed),
    activity.onStatus(heardStatus),
    decisionHealthSettings.subscribe(() => {
      awaitQuota();
      changed();
    }),
    excludedAppsSettings.subscribe(changed),
  ];
  awaitQuota();
  register(() => {
    disposed = true;
    clearTimeout(quotaTimer);
    for (const off of offs) off();
    listeners.clear();
  });

  return {
    menu: {
      read: () =>
        signMenu({
          paused: noticingSettings.get().paused,
          trouble: trouble(),
          forget: forgetState,
          app:
            app === undefined ? null : { name: app, excluded: excludedAppsSettings.includes(app) },
          announcement,
        }),
      pick(id) {
        if (id === "hour" || id === "all") return remove(id);
        if (id === "pause") togglePause();
        if (id === "app") toggleApp();
        if (id === "fix") return fix();
        if (id === "settings") deps.openSettings(NOTICING_PAGE, NOTICING_FOCUS);
      },
      subscribe,
      anchor: () => anchor,
      opened() {
        menuOpen = true;
        app = deps.frontApp();
        changed();
      },
      closed() {
        menuOpen = false;
        announcement = "";
        // A delete still running tells its end at the next open.
        if (forgetState !== "deleting") forgetState = "idle";
        changed();
      },
    },
    tell: (openMenu) => ({
      get() {
        const settings = noticingSettings.get();
        if (!settings.enabled) return null;
        const wrong = trouble();
        const shown = wrong && !wrong.passing ? wrong : null;
        const look = settings.paused ? "paused" : shown ? "trouble" : "on";
        return {
          look,
          text: shown?.text ?? t(settings.paused ? "noticing.sign_paused" : "noticing.sign_on"),
          danger: shown?.danger ?? false,
          ...(shown?.fix ? { action: { label: shown.fix, onClick: fix } } : {}),
          menuOpen,
          coversScreen: deps.takesOver(),
        };
      },
      subscribe,
      onPress(button) {
        const { x, y, width, height } = button.getBoundingClientRect();
        anchor = { head: y, chest: { x: x + width / 2, y: y + height / 2 } };
        openMenu();
      },
    }),
  };
}
