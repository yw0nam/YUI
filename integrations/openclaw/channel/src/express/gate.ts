// The client's vocabulary, and the gate that keeps a generate_express cue inside it.
export type Vocabulary = {
  emotionIds: string[];
  motionIds: string[];
  emotionTextMode: "enum" | "free";
  emotionTextMap: Record<string, string>;
};

export type Cue = { emotion_id?: string; motion_id?: string; emotion_text?: string; caption?: string };

const CAPTION_MAX_LEN = 200;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** What a hello or `vocabulary` frame declared; anything malformed reads as empty. */
export function vocabularyOf(payload: unknown): Vocabulary {
  const data = isRecord(payload) ? payload : {};
  const ids = (key: string) =>
    Array.isArray(data[key]) ? (data[key] as unknown[]).filter((id): id is string => typeof id === "string" && !!id.trim()) : [];
  const map = isRecord(data.emotion_text_map) ? data.emotion_text_map : {};
  return {
    emotionIds: ids("emotion_ids"),
    motionIds: ids("motion_ids"),
    emotionTextMode: data.emotion_text_mode === "enum" ? "enum" : "free",
    emotionTextMap: Object.fromEntries(Object.entries(map).filter(([, meaning]) => typeof meaning === "string")) as Record<string, string>,
  };
}

/** `text` split into the table's tags, longest first, and the characters no tag covers. */
function tokenize(text: string, table: Record<string, string>): [string[], string] {
  const keys = Object.keys(table)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const known: string[] = [];
  let unknown = "";
  let index = 0;
  while (index < text.length) {
    if (/\s/.test(text[index])) {
      index += 1;
      continue;
    }
    const key = keys.find((tag) => text.startsWith(tag, index));
    if (key) {
      known.push(key);
      index += key.length;
    } else {
      unknown += text[index];
      index += 1;
    }
  }
  return [known, unknown];
}

/** The cue with every value the client cannot render dropped, a warning for each drop, and the tag table when a tag was dropped. */
export function gateCue(
  args: Record<string, unknown>,
  vocabulary: Vocabulary,
): { cue: Cue; warnings: string[]; emotionTextTable?: Record<string, string> } {
  const warnings: string[] = [];
  const cue: Cue = {};
  const text = (key: string) => (typeof args[key] === "string" ? (args[key] as string) : undefined);
  const emotionId = text("emotion_id");
  if (emotionId !== undefined) {
    if (vocabulary.emotionIds.includes(emotionId)) cue.emotion_id = emotionId;
    else warnings.push(`emotion_id '${emotionId}' not in live vocabulary (dropped)`);
  }
  const motionId = text("motion_id");
  if (motionId !== undefined) {
    if (vocabulary.motionIds.includes(motionId)) cue.motion_id = motionId;
    else warnings.push(`motion_id '${motionId}' not in live vocabulary (dropped)`);
  }
  const emotionText = text("emotion_text");
  let emotionTextTable: Record<string, string> | undefined;
  if (emotionText !== undefined && vocabulary.emotionTextMode === "enum") {
    const [known, unknown] = tokenize(emotionText, vocabulary.emotionTextMap);
    if (known.length) cue.emotion_text = known.join("");
    if (unknown) {
      warnings.push(`emotion_text contains tokens not in live table (dropped): ${JSON.stringify(unknown)}`);
      emotionTextTable = vocabulary.emotionTextMap;
    }
  } else if (emotionText !== undefined) {
    cue.emotion_text = emotionText;
  }
  const caption = text("caption")?.trim();
  if (caption && caption.length > CAPTION_MAX_LEN) {
    warnings.push(`caption longer than ${CAPTION_MAX_LEN} chars (truncated)`);
    cue.caption = caption.slice(0, CAPTION_MAX_LEN);
  } else if (caption) {
    cue.caption = caption;
  }
  return { cue, warnings, ...(emotionTextTable ? { emotionTextTable } : {}) };
}
