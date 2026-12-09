import type { SubscribeFileDrop } from "../../../../../io/window/file-drop/file-drop";

/** A single audio file on Voice goes to the speaker import. Card drops keep their window-wide handler. */
export function routeVoiceDrops(
  subscribe: SubscribeFileDrop | undefined,
  acceptsVoice: () => boolean,
) {
  function forVoice(voice: boolean): SubscribeFileDrop | undefined {
    if (!subscribe) return undefined;
    return (listen) =>
      subscribe((event) => {
        if (event.type === "leave") return listen(event);
        const audio =
          acceptsVoice() &&
          event.paths.length === 1 &&
          /\.(wav|mp3|flac|ogg|aac|webm|m4a|opus)$/i.test(event.paths[0]);
        if (voice === audio) listen(event);
      });
  }
  return { voice: forVoice(true), card: forVoice(false) };
}
