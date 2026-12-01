/** The text field's slash-command layer: interceptSubmit takes a submitted /name args that names a known Skill command or Backend command and leaves any other text to send as chat. */
import type { AttachedThread } from "../../contract";
import type { BackendCommand } from "../../io/chat/push/push-frames";
import type { SkillCommand } from "../../io/mcp-host/skill-commands";
import type { SubmitInterception } from "../input/text-input";
import { createCommandList } from "./command-list";

export function createCommandInput({
  field,
  form,
  mount = form,
  label,
}: {
  field: HTMLTextAreaElement;
  form: HTMLFormElement;
  mount?: HTMLElement;
  label?: () => string;
}) {
  let commands: BackendCommand[] = [];
  let skills: SkillCommand[] = [];
  const handlers: Array<(name: string, args: string) => boolean> = [];
  const skillHandlers: Array<
    (skill: SkillCommand, args: string, threads: AttachedThread[]) => boolean
  > = [];
  const list = createCommandList({
    field,
    mount,
    commands: () => commands,
    skills: () => skills,
    label,
  });
  return {
    setCommands(next: BackendCommand[]): void {
      commands = next;
      list.refresh();
    },
    setSkills(next: SkillCommand[]): void {
      skills = next;
      list.refresh();
    },
    onCommand(cb: (name: string, args: string) => boolean): void {
      handlers.push(cb);
    },
    /** `threads` are the Thread chips the submit showed. */
    onSkill(cb: (skill: SkillCommand, args: string, threads: AttachedThread[]) => boolean): void {
      skillHandlers.push(cb);
    },
    interceptSubmit(text: string, images: string[], threads: AttachedThread[]): SubmitInterception {
      list.close();
      const typed = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(text);
      if (images.length > 0 || !typed) return false;
      const name = typed[1]!;
      const args = typed[2]?.trim() ?? "";
      const skill = skills.find((entry) => entry.name === name);
      if (skill) {
        for (const cb of skillHandlers) if (!cb(skill, args, threads)) return "refused";
        return "accepted";
      }
      if (!commands.some((cmd) => cmd.name === name)) return false;
      for (const cb of handlers) if (!cb(name, args)) return "refused";
      return "accepted";
    },
    dispose(): void {
      list.dispose();
      handlers.length = 0;
      skillHandlers.length = 0;
    },
  };
}
