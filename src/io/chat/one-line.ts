/** Strips any <observation> or <client_context> tag sequence so a block cannot close early. */
export function stripContextTags(s: string): string {
  let stripped = s;
  // Repeats until stable: removing one tag can join its neighbours into another.
  for (let prev = ""; prev !== stripped; ) {
    prev = stripped;
    stripped = stripped.replace(/<\/?(?:observation|client_context)>/gi, "");
  }
  return stripped;
}

/** Collapses whitespace to one line and strips <observation> and <client_context> tags. */
export function oneLine(s: string): string {
  return stripContextTags(s).replace(/\s+/g, " ").trim();
}

/** Collapses to one line and quotes it as a JSON string so data cannot leave its string. */
export function quoted(s: string): string {
  return JSON.stringify(oneLine(s));
}
