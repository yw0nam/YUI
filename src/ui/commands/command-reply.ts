/** The command reply card: pending, settled, and empty states with a live region and a close button. */
import "./command-reply.css";
import { createElement } from "react";
import type { CommandReplyState } from "../../io/bridge/message/message-bridge";
import { getLocale, subscribe } from "../i18n";
import { createDrawStore } from "../react-root/draw-store";
import { mountReactRoot } from "../react-root/mount-react-root";
import { markClipped } from "../scroll-fade/scroll-fade";
import { type CommandReplyDraw, CommandReplyView } from "./command-reply-view";
import { attachDragScroll } from "./drag-scroll";
import { createReplyResize } from "./reply-resize";

export function createCommandReply({ mount }: { mount: HTMLElement }) {
  const card = document.createElement("section");
  card.className = "yui-cmd-reply";
  card.setAttribute("aria-live", "polite");
  card.hidden = true;
  const closeHandlers: Array<() => void> = [];
  const draw = createDrawStore<CommandReplyDraw>({
    locale: getLocale(),
    title: "",
    running: true,
    text: null,
  });
  const view = mountReactRoot(
    card,
    createElement(CommandReplyView, {
      store: draw,
      onClose() {
        for (const cb of closeHandlers) cb();
      },
    }),
    { name: "command-reply" },
  );
  mount.append(card);
  const body = card.querySelector<HTMLElement>(".yui-cmd-reply__body")!;
  const cue = (): void => markClipped(body);
  body.addEventListener("scroll", cue);
  const offDragScroll = attachDragScroll(body);
  // Prepended after the first render, which React keeps.
  const resize = createReplyResize({ card, onResize: cue });
  const offLocale = subscribe((locale) => draw.set({ locale }));
  return {
    show(state: CommandReplyState): void {
      if (state.kind === "clear") {
        card.hidden = true;
        return;
      }
      draw.set({
        title: `${state.speaker ? `${state.speaker} · ` : ""}/${state.name}`,
        running: state.kind === "pending",
        text: state.kind === "settled" ? state.text : null,
      });
      card.hidden = false;
      resize.refresh();
    },
    onClose(cb: () => void): void {
      closeHandlers.push(cb);
    },
    dispose(): void {
      offLocale();
      offDragScroll();
      resize.dispose();
      body.removeEventListener("scroll", cue);
      closeHandlers.length = 0;
      view.unmount();
      card.remove();
    },
  };
}
