/** The Proactive page over fresh stores for the noticing and reasons tests: a fake decision server and a fake activity record. */

import { fireEvent, within } from "@testing-library/react";
import { act } from "react";
import { expect, vi } from "vitest";
import type { ActivityStatus } from "../../../../io/activity/activity-client";
import { createSettingsStores } from "../../../../settings/settings-stores";
import { renderPage } from "../test-helpers";
import { createProactivePage } from "./proactive-page";

export const ACCEPTED = {
  answers: { check: { choice: "yes", probabilities: { yes: 0.99 } } },
};

const ACTIVITY: ActivityStatus = {
  on: false,
  paused: false,
  opened_new: false,
  titles_readable: true,
};

export type Stores = ReturnType<typeof createSettingsStores>;

const pages: { unmount(): void }[] = [];

export function closePages(): void {
  act(() => {
    for (const page of pages.splice(0)) page.unmount();
  });
  document.body.innerHTML = "";
  localStorage.clear();
}

/** Opens the page; `stores` sets them up before it renders, `answer` is the decision server's reply. */
export async function openPage(
  o: {
    stores?(stores: Stores): void;
    answer?(): Response;
    titlesReadable?: boolean;
    deleteGate?: Promise<void>;
  } = {},
) {
  const stores = createSettingsStores({ locale: "en" });
  o.stores?.(stores);
  const requests: { url: string; key: string | null }[] = [];
  const activity = {
    readable: o.titlesReadable ?? true,
    deletedSince: [] as number[],
    refuseDelete: false,
  };
  const openScreenSettings = vi.fn();
  const page = renderPage(
    createProactivePage({
      ...stores,
      openPersona: () => {},
      listOpenApps: async () => ["Slack"],
      noticing: {
        settings: stores.noticingSettings,
        keys: stores.decisionKeySettings,
        health: stores.decisionHealthSettings,
        reasons: stores.speakingReasonsSettings,
        activity: {
          status: async () => ({ ...ACTIVITY, titles_readable: activity.readable }),
          deleteSince: async (ms) => {
            await o.deleteGate;
            if (activity.refuseDelete) throw new Error("incomplete");
            activity.deletedSince.push(ms);
          },
        },
        getFetch: async () => async (input, init) => {
          const headers = new Headers(init?.headers);
          requests.push({
            url: String(input),
            key: headers.get("x-goog-api-key") ?? headers.get("authorization"),
          });
          return o.answer?.() ?? Response.json(ACCEPTED);
        },
        openScreenSettings,
      },
      log: { debug() {}, info() {}, warn() {}, error() {} },
    }),
  );
  pages.push(page);
  const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
  await settle();

  /** The section under this heading. */
  const section = (title: string): HTMLElement => {
    const headings = [...page.el.querySelectorAll("h2")];
    expect(headings.map((h) => h.textContent)).toContain(title);
    return headings.find((h) => h.textContent === title)!.closest<HTMLElement>(".yui-sec")!;
  };
  /** One section's controls, by the names the user reads. */
  const inSection = (title: string) => {
    const el = section(title);
    const q = within(el);
    const click = async (role: "button" | "switch" | "radio", name: string) => {
      fireEvent.click(q.getByRole(role, { name }));
      await settle();
    };
    return {
      el,
      /** The text the user sees, without what is hidden. */
      text: () => {
        const shown = el.cloneNode(true) as HTMLElement;
        for (const hidden of shown.querySelectorAll("[hidden]")) hidden.remove();
        return shown.textContent ?? "";
      },
      click,
      button: (name: string) => q.queryByRole<HTMLButtonElement>("button", { name }),
      toggle: (name: string) => {
        const sw = q.getByRole<HTMLButtonElement>("switch", { name });
        return { on: sw.getAttribute("aria-checked") === "true", disabled: sw.disabled };
      },
      field: (name: string) => q.getByLabelText<HTMLInputElement>(name),
      type: (name: string, value: string) => {
        const field = q.getByLabelText<HTMLInputElement>(name);
        act(() => field.focus());
        fireEvent.input(field, { target: { value } });
      },
      leave: () => act(() => (document.activeElement as HTMLElement | null)?.blur()),
      list: () => [...el.querySelectorAll("li")].map((li) => li.textContent),
    };
  };
  return {
    page,
    stores,
    requests,
    activity,
    openScreenSettings,
    settle,
    noticing: () => inSection("What she notices"),
    reasons: () => inSection("Why she speaks up"),
  };
}

/** Remembering turned on over a key Google accepted. */
export function running(stores: Stores): void {
  stores.noticingSettings.setKey("google", "made-up-key");
  stores.noticingSettings.setAccepted("google", true);
  stores.noticingSettings.setEnabled(true);
}
