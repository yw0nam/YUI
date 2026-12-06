/** The Developer Tools window's facade: one React root over the window, and the section it shows. */

import "./devtools.css";
import { createElement, createRef } from "react";
import { flushSync } from "react-dom";
import type { createContextHistory } from "../../../io/chat/conversation/context-history";
import type { ContextWordingSettingsStore } from "../../../settings/backend/context-wording-settings";
import type { createEndpointsSettings } from "../../../settings/backend/endpoints-settings";
import type { TabsHandle } from "../../../ui/controls/tabs";
import { mountReactRoot } from "../../../ui/react-root/mount-react-root";
import { type DevtoolsSection, DevtoolsWindow } from "./devtools-window";
import { createMotionLoad, type LoadMotionPreview } from "./motion-preview/motion-load";

const defaultLoadMotionPreview: LoadMotionPreview = async (view) =>
  (await import("./motion-preview/motion-preview")).mountMotionPreview(view);

interface DevtoolsShellOptions {
  mount: HTMLElement;
  history: ReturnType<typeof createContextHistory>;
  endpointsSettings: ReturnType<typeof createEndpointsSettings>;
  contextWordingSettings: ContextWordingSettingsStore;
  defaultContextWindow?: number;
  /** Loads the motion preview into the Motion panel's view, on the panel's first activation; defaults to the preview module. */
  loadMotionPreview?: LoadMotionPreview;
}

export function createDevtoolsShell(options: DevtoolsShellOptions): {
  readonly active: DevtoolsSection;
  /** Resolves once any motion-preview load triggered by this activation settles. */
  activate(section: DevtoolsSection): Promise<void>;
  dispose(): void;
} {
  const tabs = createRef<TabsHandle>();
  const motion = createMotionLoad(options.loadMotionPreview ?? defaultLoadMotionPreview);
  const root = mountReactRoot(
    options.mount,
    createElement(DevtoolsWindow, {
      tabs,
      history: options.history,
      endpoints: options.endpointsSettings,
      contextWordingSettings: options.contextWordingSettings,
      defaultContextWindow: options.defaultContextWindow,
      motion,
    }),
    { name: "devtools", title: "root_fallback.devtools_title" },
  );

  return {
    get active() {
      return tabs.current!.selected() as DevtoolsSection;
    },
    activate(section) {
      // The selection starts the motion load; this only waits for it.
      flushSync(() => tabs.current!.select(section));
      return section === "motion" ? motion.settled() : Promise.resolve();
    },
    dispose() {
      motion.dispose();
      root.unmount();
    },
  };
}
