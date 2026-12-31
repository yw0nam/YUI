/** The framing every chat transport puts around the rendered client context: bare observation tags. */

/** Wraps the rendered client context in the bare `<observation>` block, with no header line. */
export function frameClientContext(body: string): string {
  return ["<observation>", body, "</observation>"].join("\n");
}

/** One turn's trailing user content: the framed observation block, then the user's text when there is one. */
export function turnContent(framedClientContext: string, userText: string | undefined): string {
  return [framedClientContext, userText].filter(Boolean).join("\n\n");
}
