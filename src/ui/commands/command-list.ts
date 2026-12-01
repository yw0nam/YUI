/** The command listbox above the field: the matching Skill commands and Backend commands in two groups, the footer counts, and the pick and activation keys. */
import "./command-list.css";
import type { BackendCommand } from "../../io/chat/push/push-frames";
import type { SkillCommand } from "../../io/mcp-host/skill-commands";
import { subscribe, t } from "../i18n";
import { createListbox } from "../listbox/listbox";
import { attachDragScroll } from "./drag-scroll";

/** One row: a Skill command's argument hint, or a Backend command's `args`, as its hint. */
interface Row {
  name: string;
  description: string;
  hint: string;
}

export function createCommandList({
  field,
  mount,
  commands,
  skills = () => [],
  label = () => t("command.list_label"),
}: {
  field: HTMLTextAreaElement;
  mount: HTMLElement;
  commands: () => BackendCommand[];
  skills?: () => SkillCommand[];
  label?: () => string;
}): { refresh(): void; close(): void; dispose(): void } {
  const root = document.createElement("div");
  root.className = "yui-cmd-list";
  root.hidden = true;
  const rows = document.createElement("div");
  rows.className = "yui-cmd-list__rows";
  rows.id = `yui-cmd-list-${crypto.randomUUID()}`;
  const footer = document.createElement("div");
  footer.className = "yui-cmd-list__footer";
  const count = document.createElement("span");
  const usage = document.createElement("span");
  footer.append(count, usage);
  root.append(rows, footer);
  mount.prepend(root);
  let matches: Row[] = [];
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
      usage.textContent = `/${row.name}${row.hint ? ` ${row.hint}` : ""}`;
    },
  });
  const { close } = box;
  function groups(): { label: string; rows: Row[] }[] {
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
  function allRows(): Row[] {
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
    rows.replaceChildren();
    options = [];
    for (const group of shown) {
      if (group.rows.length === 0) continue;
      const section = document.createElement("div");
      section.setAttribute("role", "group");
      section.setAttribute("aria-label", group.label);
      const heading = document.createElement("div");
      heading.className = "yui-cmd-list__group";
      heading.setAttribute("aria-hidden", "true");
      heading.textContent = group.label;
      section.append(heading);
      for (const entry of group.rows) {
        const row = document.createElement("div");
        row.className = "yui-cmd-list__row";
        row.id = `${rows.id}-${options.length}`;
        const name = document.createElement("span");
        name.textContent = `/${entry.name}`;
        if (entry.hint) {
          const hint = document.createElement("span");
          hint.className = "yui-cmd-list__hint";
          hint.textContent = entry.hint;
          name.append(hint);
        }
        const description = document.createElement("span");
        description.className = "yui-cmd-list__description";
        description.textContent = entry.description;
        row.append(name, description);
        section.append(row);
        options.push(row);
      }
      rows.append(section);
    }
    rows.setAttribute("aria-label", label());
    const [skillCount, commandCount] = shown.map((group) => group.rows.length);
    const one = skillCount === 1 ? "_one" : "";
    count.textContent =
      skillCount && commandCount
        ? t(`command.count_both${one}`, { n: skillCount, m: commandCount })
        : skillCount
          ? t(`command.count_skills${one}`, { n: skillCount })
          : t("command.count", { n: commandCount });
    box.set(options.map((el, i) => ({ id: String(i), el })));
    box.open();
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
      root.remove();
    },
  };
}
