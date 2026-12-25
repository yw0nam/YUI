import { $, announce, show } from "../shared/dom";
import { handFocus } from "./focus";
import { arrange } from "./layout";

const card = $("take"),
  copy = $("copy"),
  how = $("how"),
  prompt = $("prompt");
const PASTE = how.textContent;

let back = 0;
copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(prompt.textContent ?? "");
    how.textContent = PASTE;
    copy.textContent = "Copied";
    announce("Copied. Paste it to your agent.");
    clearTimeout(back);
    back = window.setTimeout(() => {
      copy.textContent = "Copy";
    }, 2000);
  } catch {
    getSelection()?.selectAllChildren(prompt);
    how.textContent = "Copy failed. Copy the selected text.";
    announce(how.textContent);
  }
});
$("replay").addEventListener("click", () => location.reload());

export function showTake() {
  show(card, true);
  show($("replay"), true);
  arrange();
  handFocus(copy, $("browser"));
  announce("Your agent is still in the terminal. The line to paste is ready to copy.");
}
