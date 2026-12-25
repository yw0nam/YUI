import { typeOut, wait } from "../shared/clock";
import { $, announce, reduced, show } from "../shared/dom";
import { layout } from "./layout";

const form = $<HTMLFormElement>("ask");

/** Shows the line in the input, ready to send. */
export async function askSent(line: string) {
  const text = $("askText"),
    send = form.querySelector("button") as HTMLButtonElement;
  layout();
  show(form, true);
  const sent = new Promise<void>((resolve) => {
    form.addEventListener(
      "submit",
      (e) => {
        e.preventDefault();
        resolve();
      },
      { once: true },
    );
  });
  announce(`The input says: ${line} Press Send.`);
  if (reduced) text.textContent = line;
  else {
    await wait(250);
    await Promise.race([
      sent,
      typeOut(line, 26, (part) => {
        text.textContent = part;
      }),
    ]);
  }
  // On a narrow page the line has wrapped and the input is taller now.
  layout();
  send.focus({ preventScroll: true });
  await sent;
  show(form, false);
}
