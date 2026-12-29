/** Shows an app notice as one line in her speech bubble, without voice. */

/** The bubble calls a notice needs. */
export interface NoticeSurfaces {
  beginSpeech(): void;
  pushSpeech(text: string): void;
  endSpeech(): void;
}

export function sayNotice(surfaces: NoticeSurfaces, text: string): void {
  surfaces.beginSpeech();
  surfaces.pushSpeech(text);
  surfaces.endSpeech();
}
