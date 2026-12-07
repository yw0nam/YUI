/** The text field's slash-command layer: interceptSubmit takes a submitted /name args that names a known Backend command, and a sent /name args that names a known Skill command goes to the submit handlers as its args with the skill; any other text sends as chat. */
import type {
  AttachedFileContext,
  AttachedThread,
  DroppedInspectItem,
  SkillCall,
} from "../../contract";
import type { BackendCommand } from "../../io/chat/push/push-frames";
import type { SkillCommand } from "../../io/mcp-host/skill-commands";
import type { SubmitInterception } from "../input/text-input";
import { createCommandList } from "./command-list";

/** A sent message: the text, images, Threads, Skill command, and attached local files. */
export type SkillSubmitHandler = (
  text: string,
  images: string[],
  threads: AttachedThread[],
  skill?: SkillCall,
  files?: AttachedFileContext[],
) => void;

const TYPED = /^\/(\S+)(?:\s+([\s\S]*))?$/;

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
  const submitHandlers: SkillSubmitHandler[] = [];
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
    onSubmit(cb: SkillSubmitHandler): void {
      submitHandlers.push(cb);
    },
    /** The text input's submit, wired to its onSubmit: a Skill command's line leaves as its args with the skill. */
    submitted(
      text: string,
      images: string[],
      threads: AttachedThread[],
      files?: AttachedFileContext[],
    ): void {
      const typed = images.length === 0 && !files?.length ? TYPED.exec(text) : null;
      const skill = skills.find((entry) => entry.name === typed?.[1]);
      const args = typed?.[2]?.trim() ?? "";
      for (const cb of submitHandlers) {
        if (files?.length) {
          cb(
            skill ? args : text,
            images,
            threads,
            skill ? { ...skill.call, args } : undefined,
            files,
          );
        } else if (skill) {
          cb(args, images, threads, { ...skill.call, args });
        } else {
          cb(text, images, threads);
        }
      }
    },
    interceptSubmit(
      text: string,
      images: string[],
      files?: DroppedInspectItem[],
    ): SubmitInterception {
      list.close();
      const typed = TYPED.exec(text);
      if (images.length > 0 || (files && files.length > 0) || !typed) return false;
      const name = typed[1]!;
      // A Skill command sends as chat, so the busy rule of a chat send holds it.
      if (skills.some((entry) => entry.name === name)) return false;
      if (!commands.some((cmd) => cmd.name === name)) return false;
      const args = typed[2]?.trim() ?? "";
      for (const cb of handlers) if (!cb(name, args)) return "refused";
      return "accepted";
    },
    dispose(): void {
      list.dispose();
      handlers.length = 0;
      submitHandlers.length = 0;
    },
  };
}
