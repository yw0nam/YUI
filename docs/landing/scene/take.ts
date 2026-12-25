import { wait } from "../shared/clock";
import { $, announce, show } from "../shared/dom";
import { layout } from "./layout";

const card = $("take"),
  copy = $("copy"),
  prompt = $("prompt");

copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(prompt.textContent ?? "");
    copy.textContent = "Copied";
    announce("Copied.");
    await wait(2000);
    copy.textContent = "Copy";
  } catch {
    getSelection()?.selectAllChildren(prompt);
  }
});
$("replay").addEventListener("click", () => location.reload());

export function showTake() {
  show(card, true);
  show($("replay"), true);
  layout();
  announce("Want to bring your waifu to your desktop? The install prompt is ready to copy.");
}
