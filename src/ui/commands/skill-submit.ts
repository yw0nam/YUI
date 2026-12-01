/** A field's Skill commands: a picked skill's body is read, then the submit handlers get the typed text with the skill; a body that cannot be read sends the line as plain text. */
import type { AttachedThread, SkillTurn } from "../../contract";
import type { SkillCommand } from "../../io/mcp-host/skill-commands";

export type SkillSubmitHandler = (
  text: string,
  images: string[],
  threads: AttachedThread[],
  skill?: SkillTurn,
) => void;

export function createSkillSubmit(deps: {
  commands: {
    onSkill(cb: (skill: SkillCommand, args: string, threads: AttachedThread[]) => boolean): void;
  };
  input: {
    onSubmit(cb: (text: string, images: string[], threads: AttachedThread[]) => void): void;
  };
  /** While it returns true a skill is not sent and its line stays, as chat is. */
  busy(): boolean;
}): { onSubmit(cb: SkillSubmitHandler): void; dispose(): void } {
  const handlers: SkillSubmitHandler[] = [];
  const submit: SkillSubmitHandler = (...args) => {
    for (const cb of handlers) cb(...args);
  };
  deps.input.onSubmit((text, images, threads) => submit(text, images, threads));
  deps.commands.onSkill((skill, args, threads) => {
    if (deps.busy()) return false;
    skill.read().then(
      (body) => submit(args, [], threads, { name: skill.name, body }),
      () => submit(`/${skill.name} ${args}`.trimEnd(), [], threads),
    );
    return true;
  });
  return {
    onSubmit(cb) {
      handlers.push(cb);
    },
    dispose() {
      handlers.length = 0;
    },
  };
}
