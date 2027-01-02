/** The settings panel on its Talk first tab over fresh stores, for the noticing and reasons tests: a fake decision server and a fake activity record. */

import { fireEvent, within } from "@testing-library/react";
import { act } from "react";
import { expect, vi } from "vitest";
import type { ActivityStatus } from "../../../../../io/activity/activity-client";
import type { WebSocketClientState } from "../../../../../io/chat/websocket/websocket-client";
import type { PageRequest } from "../../../../../settings/panels/settings-tabs";
import { createPresetRegistry } from "../../../../../settings/preset/preset-registry";
import { createSettingsStores } from "../../../../../settings/settings-stores";
import { createQuickControls } from "../../quick-controls";
import { rowNamed } from "../../tabs/rest-test-helpers";
import { defaultQcArgs, fakeWebSocketPort, optionNames, pickOption } from "../../test-helpers";

export const ACCEPTED = {
  answers: { check: { type: "noul", noul: 0.99 } },
};
export const SEES = "Remembers what I'm doing";
export const WHY = "Why Mio speaks up";
export const REMEMBER = "Remember open apps and windows";

const AGENT_URL = "http://127.0.0.1:8642";

export type Stores = ReturnType<typeof createSettingsStores>;

const panels: { dispose(): void }[] = [];

export function closePanels(): void {
  act(() => {
    for (const panel of panels.splice(0)) panel.dispose();
  });
  document.body.innerHTML = "";
  localStorage.clear();
}

/** Remembering turned on over a key Google accepted. */
export function running(stores: Stores): void {
  stores.noticingSettings.setKey("google", "made-up-key");
  stores.noticingSettings.setAccepted("google", true);
  stores.noticingSettings.setEnabled(true);
}

interface PanelOptions {
  /** Sets the stores up before the panel is built. */
  stores?(stores: Stores): void;
  /** The decision server's reply. */
  answer?(): Response | Promise<Response>;
  titlesReadable?: boolean;
  frontWindowSupported?: boolean;
  /** Whether the activity record opened; derived from the switch when absent. */
  recordOpen?: boolean;
  /** Holds a delete until it resolves. */
  deleteGate?: Promise<void>;
  agent?: WebSocketClientState;
  request?: PageRequest;
  /** Where the panel goes; a new element in the body when absent. */
  mount?: HTMLElement;
}

/** Opens the panel on Talk first and reads it by the names the user reads. */
export async function openPanel(o: PanelOptions = {}) {
  localStorage.setItem(
    "yui.presets",
    JSON.stringify({ active: "mio", list: [{ id: "mio", name: "Mio" }] }),
  );
  const stores = createSettingsStores({ locale: "en" });
  stores.endpointsSettings.set({ chat_api: "websocket", chat_base_url: AGENT_URL });
  o.stores?.(stores);
  const requests: { url: string; key: string | null }[] = [];
  const statusListeners = new Set<(status: ActivityStatus) => void>();
  const activity = {
    readable: o.titlesReadable ?? true,
    deletedSince: [] as number[],
    refuseDelete: false,
    failed: o.recordOpen === false,
    /** The shell reports after a configure. */
    report(failed: boolean): void {
      activity.failed = failed;
      for (const listener of statusListeners) listener(status());
    },
  };
  const status = (): ActivityStatus => ({
    on: !activity.failed && stores.noticingSettings.get().enabled,
    failed: activity.failed,
    paused: false,
    opened_new: false,
    titles_readable: activity.readable,
  });
  const remove = async (ms: number): Promise<void> => {
    await o.deleteGate;
    if (activity.refuseDelete) throw new Error("incomplete");
    activity.deletedSince.push(ms);
  };
  const openScreenSettings = vi.fn();
  const closeWindow = vi.fn();
  const agent = fakeWebSocketPort(o.agent ?? { kind: "ready", chat_id: "c", base_url: AGENT_URL });
  const baseArgs = defaultQcArgs(
    o.mount ?? document.body.appendChild(document.createElement("div")),
  );
  const qc = createQuickControls({
    ...baseArgs,
    ...stores,
    sourceProvider: {
      ...baseArgs.sourceProvider,
      frontWindowSupported: async () => o.frontWindowSupported ?? true,
    },
    webSocketClient: agent,
    onCloseWindow: closeWindow,
    presetRegistry: createPresetRegistry(),
    listOpenApps: async () => ["Slack"],
    noticing: {
      settings: stores.noticingSettings,
      keys: stores.decisionKeySettings,
      health: stores.decisionHealthSettings,
      timing: stores.noticingTimingSettings,
      reasons: stores.speakingReasonsSettings,
      activity: {
        status: async () => status(),
        onStatus(listener) {
          statusListeners.add(listener);
          void Promise.resolve().then(() => listener(status()));
          return () => void statusListeners.delete(listener);
        },
        deleteSince: remove,
        deleteAll: () => remove(0),
      },
      getFetch: async () => async (input, init) => {
        const headers = new Headers(init?.headers);
        requests.push({
          url: String(input),
          key: headers.get("x-goog-api-key") ?? headers.get("authorization"),
        });
        return (await o.answer?.()) ?? Response.json(ACCEPTED);
      },
      openScreenSettings,
    },
  });
  panels.push(qc);
  act(() => qc.open(o.request ?? { page: "talk" }));
  const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
  await settle();
  const tab = qc.el.querySelector<HTMLElement>("#yui-panel-talk")!;

  /** The row whose closed line starts with this name, opened. */
  const open = (name: string, root: HTMLElement = tab): HTMLElement => {
    const row = rowNamed(root, name);
    expect(row, `the row "${name}"`).toBeInstanceOf(HTMLElement);
    act(() => {
      row!.open = true;
    });
    return row!;
  };
  /** The value a closed row shows beside its name. */
  const value = (name: string, root: HTMLElement = tab): string | null =>
    rowNamed(root, name)?.querySelector(".yui-disclosure-row__value")?.textContent ?? null;

  /** What one row holds, by the names the user reads. */
  const inside = (el: HTMLElement) => {
    const q = within(el);
    const only = <T extends HTMLElement>(role: string, name: string): T => {
      const found = q.queryAllByRole(role, { name });
      expect(found, `one ${role} "${name}"`).toHaveLength(1);
      return found[0] as T;
    };
    const field = (name: string): HTMLInputElement => {
      const found = q.queryAllByLabelText(name, { selector: "input, textarea" });
      expect(found, `one field "${name}"`).toHaveLength(1);
      return found[0] as HTMLInputElement;
    };
    return {
      el,
      field,
      text: () => (el.textContent ?? "").replace(/\s+/g, " "),
      button: (name: string) => q.queryByRole<HTMLButtonElement>("button", { name }),
      hasSwitch: (name: string) => q.queryByRole("switch", { name }) !== null,
      toggle: (name: string) => {
        const sw = only<HTMLButtonElement>("switch", name);
        return { on: sw.getAttribute("aria-checked") === "true", disabled: sw.disabled };
      },
      click: async (role: "button" | "switch" | "radio", name: string, detail = 1) => {
        fireEvent.click(only(role, name), { detail });
        await settle();
      },
      /** What a dropdown shows closed, then the names it lists. */
      choices: async (name: string) => {
        const trigger = only("combobox", name);
        return [trigger.textContent, await optionNames(trigger)];
      },
      choose: (name: string, option: string) => pickOption(only("combobox", name), option),
      type: (name: string, text: string) => {
        const input = field(name);
        act(() => input.focus());
        fireEvent.input(input, { target: { value: text } });
      },
      leave: () => act(() => (document.activeElement as HTMLElement | null)?.blur()),
    };
  };
  return {
    qc,
    tab,
    stores,
    requests,
    activity,
    agent,
    openScreenSettings,
    closeWindow,
    settle,
    open,
    value,
    inside,
    sees: () => inside(open(SEES)),
    why: () => inside(open(WHY)),
  };
}
