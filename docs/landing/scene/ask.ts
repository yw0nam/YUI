import { typeOut, wait } from "../shared/clock";
import { $, announce, reduced, show } from "../shared/dom";
import { layout } from "./layout";

const form = $<HTMLFormElement>("ask");
let send = () => {};
// The form still takes a press while it fades, and none of them goes to the browser.
form.addEventListener("submit", (e) => {
  e.preventDefault();
  send();
});

/** Shows the line in the input, ready to send. */
export async function askSent(line: string) {
  const text = $("askText");
  layout();
  show(form, true);
  const sent = new Promise<void>((resolve) => {
    send = resolve;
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
  form.querySelector("button")?.focus({ preventScroll: true });
  await sent;
  show(form, false);
}
