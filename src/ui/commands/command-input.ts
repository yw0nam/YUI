/** The text field's slash-command layer: interceptSubmit takes a submitted /name args that names a known Backend command, and a sent /name args that names a known Skill command goes to the submit handlers as its args with the skill; any other text sends as chat. */
import type { AttachedThread, SkillCall } from "../../contract";
import type { BackendCommand } from "../../io/chat/websocket/websocket-frames";
import type { SkillCommand } from "../../io/mcp-host/skill-commands";
import type { SubmitInterception } from "../input/text-input";
import { createCommandList } from "./command-list";

/** A sent message: the text, images and Threads, and the Skill command it ran. */
export type SkillSubmitHandler = (
  text: string,
  images: string[],
  threads: AttachedThread[],
  skill?: SkillCall,
) => void;

const TYPED = /^\/(\S+)(?:\s+([\s\S]*))?$/;

export function createCommandInput({
  field,
  form,
  mount = form,
  label,
  onOpen,
}: {
  field: HTMLTextAreaElement;
  form: HTMLFormElement;
  mount?: HTMLElement;
  label?: () => string;
  onOpen?: () => void;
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
    onOpen,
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
    submitted(text: string, images: string[], threads: AttachedThread[]): void {
      const typed = images.length === 0 ? TYPED.exec(text) : null;
      const skill = skills.find((entry) => entry.name === typed?.[1]);
      const args = typed?.[2]?.trim() ?? "";
      for (const cb of submitHandlers) {
        if (skill) cb(args, images, threads, { ...skill.call, args });
        else cb(text, images, threads);
      }
    },
    interceptSubmit(text: string, images: string[]): SubmitInterception {
      list.close();
      const typed = TYPED.exec(text);
      if (images.length > 0 || !typed) return false;
      const name = typed[1]!;
      // A Skill command sends as chat, so the busy rule of a chat send holds it.
      if (skills.some((entry) => entry.name === name)) return false;
      if (!commands.some((cmd) => cmd.name === name)) return false;
      const args = typed[2]?.trim() ?? "";
      for (const cb of handlers) if (!cb(name, args)) return "refused";
      return "accepted";
    },
    closeList(): void {
      list.close();
    },
    dispose(): void {
      list.dispose();
      handlers.length = 0;
      submitHandlers.length = 0;
    },
  };
}
