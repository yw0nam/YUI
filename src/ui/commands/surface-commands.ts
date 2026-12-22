/** A surface's command input with its busy guard: refuses a Backend command while the turn is busy. */
import { t } from "../i18n";
import type { createTextInput } from "../input/text-input";
import { createCommandInput } from "./command-input";

export function createSurfaceCommands(deps: {
  field: HTMLTextAreaElement;
  form: HTMLFormElement;
  input: Pick<ReturnType<typeof createTextInput>, "setBusy" | "showInputError" | "onSubmit">;
  onOpen?: () => void;
}) {
  const commands = createCommandInput({
    field: deps.field,
    form: deps.form,
    onOpen: deps.onOpen,
  });
  deps.input.onSubmit(commands.submitted);
  let busy = false;
  const busyHandlers: Array<(busy: boolean) => void> = [];
  return {
    ...commands,
    setBusy(next: boolean): void {
      const changed = next !== busy;
      busy = next;
      deps.input.setBusy(next);
      if (changed) for (const cb of [...busyHandlers]) cb(next);
    },
    isBusy: () => busy,
    onBusyChange(cb: (busy: boolean) => void): () => void {
      busyHandlers.push(cb);
      return () => {
        const index = busyHandlers.indexOf(cb);
        if (index >= 0) busyHandlers.splice(index, 1);
      };
    },
    onCommand(cb: (name: string, args: string) => boolean): void {
      commands.onCommand((name, args) => {
        if (busy) {
          deps.input.showInputError(t("command.busy_self"));
          return false;
        }
        return cb(name, args);
      });
    },
    dispose(): void {
      busyHandlers.length = 0;
      commands.dispose();
    },
  };
}
