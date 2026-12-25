import { ASK_LINE } from "../lines";
import { typeOut, wait } from "../shared/clock";
import { $, announce, reduced, show } from "../shared/dom";
import { hush, showSound } from "../voice";
import { arrange } from "./layout";

const form = $<HTMLFormElement>("ask");
let send = () => {};
// The form still takes a press while it fades, and none of them goes to the browser.
form.addEventListener("submit", (e) => {
  e.preventDefault();
  send();
});

/** Shows the line in the input, ready to send; settles when the visitor has sent it. */
export async function askSent(): Promise<void> {
  const text = $("askText");
  showSound();
  arrange();
  show(form, true);
  const sent = new Promise<void>((resolve) => {
    send = resolve;
  });
  announce(`The input says: ${ASK_LINE} Press Send.`);
  if (reduced) text.textContent = ASK_LINE;
  else {
    await wait(250);
    await Promise.race([
      sent,
      typeOut(ASK_LINE, 26, (part) => {
        text.textContent = part;
      }),
    ]);
  }
  // On a narrow page the line has wrapped and the input is taller now.
  arrange();
  form.querySelector("button")?.focus({ preventScroll: true });
  await sent;
  show(form, false);
  hush();
}
