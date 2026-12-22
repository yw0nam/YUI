/** The command listbox above the field: the matching Skill commands and Backend commands in two groups, the footer counts, and the pick and activation keys. */
import "./command-list.css";
import { createElement } from "react";
import type { BackendCommand } from "../../io/chat/websocket/websocket-frames";
import type { SkillCommand } from "../../io/mcp-host/skill-commands";
import { subscribe, t } from "../i18n";
import { createListbox } from "../listbox/listbox";
import { createDrawStore } from "../react-root/draw-store";
import { mountReactRoot } from "../react-root/mount-react-root";
import { type CommandListDraw, CommandListView, type CommandRow } from "./command-list-view";
import { attachDragScroll } from "./drag-scroll";

export function createCommandList({
  field,
  mount,
  commands,
  skills = () => [],
  label = () => t("command.list_label"),
  onOpen,
}: {
  field: HTMLTextAreaElement;
  mount: HTMLElement;
  commands: () => BackendCommand[];
  skills?: () => SkillCommand[];
  label?: () => string;
  onOpen?: () => void;
}): { refresh(): void; close(): void; dispose(): void } {
  const root = document.createElement("div");
  root.className = "yui-cmd-list";
  root.hidden = true;
  const draw = createDrawStore<CommandListDraw>({ groups: [], count: "", usage: "" });
  const id = `yui-cmd-list-${crypto.randomUUID()}`;
  const view = mountReactRoot(root, createElement(CommandListView, { id, store: draw }), {
    name: "command-list",
  });
  mount.prepend(root);
  const rows = root.querySelector<HTMLElement>(".yui-cmd-list__rows")!;
  let matches: CommandRow[] = [];
  let options: HTMLElement[] = [];
  const box = createListbox({
    field,
    root: rows,
    container: root,
    onPick: (id) => pick(Number(id)),
    passEnter: () => allRows().some((row) => field.value === `/${row.name}`),
    onActivate(index) {
      options[index]!.scrollIntoView?.({ block: "nearest" });
      const row = matches[index]!;
      draw.set({ usage: `/${row.name}${row.hint ? ` ${row.hint}` : ""}` });
    },
  });
  const { close } = box;
  function groups(): { label: string; rows: CommandRow[] }[] {
    return [
      {
        label: t("command.group_skills"),
        rows: skills().map(({ name, description, hint }) => ({ name, description, hint })),
      },
      {
        label: t("command.group_commands"),
        rows: commands().map(({ name, description, args }) => ({ name, description, hint: args })),
      },
    ];
  }
  function allRows(): CommandRow[] {
    return groups().flatMap((group) => group.rows);
  }
  function refresh(reset = false): void {
    const active = reset ? 0 : Math.max(0, box.active());
    const fragment = /^\/([a-z0-9_:-]*)$/.exec(field.value);
    const shown = groups().map((group) => ({
      ...group,
      rows: fragment ? group.rows.filter((row) => row.name.startsWith(fragment[1]!)) : [],
    }));
    matches = shown.flatMap((group) => group.rows);
    if (matches.length === 0) {
      close();
      return;
    }
    const [skillCount, commandCount] = shown.map((group) => group.rows.length);
    const counted = (key: string, n: number): string[] =>
      n === 0 ? [] : [t(n === 1 ? `${key}_one` : key, { n })];
    draw.set({
      groups: shown,
      label: label(),
      count: [
        ...counted("command.count_skills", skillCount!),
        ...counted("command.count", commandCount!),
      ].join(" · "),
    });
    options = [...rows.querySelectorAll<HTMLElement>(".yui-cmd-list__row")];
    box.set(options.map((el, i) => ({ id: String(i), el })));
    const wasOpen = box.isOpen();
    box.open();
    if (!wasOpen) onOpen?.();
    box.activate(Math.min(active, matches.length - 1));
  }
  function pick(index: number): void {
    field.value = `/${matches[index]!.name} `;
    field.setSelectionRange(field.value.length, field.value.length);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    close();
  }
  function onInput(): void {
    refresh(true);
  }
  const offDragScroll = attachDragScroll(rows, box.pickTarget);
  field.addEventListener("input", onInput);
  const offLocale = subscribe(() => {
    if (!root.hidden) refresh();
  });
  return {
    refresh,
    close,
    dispose() {
      offLocale();
      field.removeEventListener("input", onInput);
      offDragScroll();
      box.dispose();
      view.unmount();
      root.remove();
    },
  };
}
