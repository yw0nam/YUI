// The mapping between a core question record and the push-transport Ask frames: record to `ask`, Answer to record answers.
import type { AskUserQuestion, QuestionOption, QuestionRecord } from "../gateway/questions.js";
import type { Frame } from "../transport/frames.js";

/** The record as one `ask` frame, or null when it cannot be shown to the client. */
export function recordToAsk(record: QuestionRecord): Frame | null {
  if (!record || typeof record !== "object" || record.status !== "pending" || !record.questions?.length) return null;
  if (record.questions.some((question) => question.isSecret === true)) return null;
  const questions = record.questions.map((question, index) => {
    const options = Array.isArray(question.options) ? question.options : [];
    if (options.length > 6) return null;
    if (!options.length && question.isOther !== true) return null;
    const described = options.filter((option) => typeof option.description === "string" && option.description);
    const prompt = [
      question.header ? `**${question.header}**` : "",
      question.question,
      described.length ? described.map(bullet).join("\n") : "",
      question.url && !question.question.includes(question.url) ? question.url : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    if (!prompt) return null;
    return {
      id: `q${index + 1}`,
      prompt,
      choices: options.map((option, choice) => ({ id: `c${choice + 1}`, label: option.label })),
      ...(question.multiSelect === true ? { multiple: true } : {}),
      text: question.isOther === true,
    };
  });
  if (questions.some((question) => question === null)) return null;
  return { type: "ask", ask: { ask_id: record.id, questions: questions as NonNullable<(typeof questions)[number]>[] }, expires_at: record.expiresAtMs };
}

function bullet(option: QuestionOption): string {
  return `- **${option.label}**: ${option.description}`;
}

/** The option value a choice id names, `value ?? label` as core's validation takes it. */
function pickOf(question: AskUserQuestion, choice: string): string | undefined {
  const index = /^c([1-9]\d*)$/.exec(choice);
  const option = index ? question.options[Number(index[1]) - 1] : undefined;
  return option ? (option.value ?? option.label) : undefined;
}

/** The client's Answer as the record's answer map, keyed by each question's questionId, or null when the Answer breaks the answer contract. */
export function answerToRecord(answers: unknown, record: QuestionRecord): Record<string, string[]> | null {
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return null;
  const questions = new Map(record.questions.map((question, index) => [`q${index + 1}`, question]));
  const entries = Object.entries(answers as Record<string, unknown>);
  if (entries.length !== questions.size || entries.some(([id]) => !questions.has(id))) return null;
  const out: Record<string, string[]> = {};
  for (const [id, entry] of entries) {
    const question = questions.get(id) as AskUserQuestion;
    const value = entryAnswers(entry, question);
    if (!value) return null;
    out[question.questionId] = value;
  }
  return out;
}

/** One question's answer entry: the picks in the question's option order, then free text when the question takes it. */
function entryAnswers(entry: unknown, question: AskUserQuestion): string[] | null {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  const { choice, choices, text } = entry as { choice?: unknown; choices?: unknown; text?: unknown };
  const free = textAnswer(text, question);
  if (question.multiSelect === true) {
    if (choice !== undefined) return null;
    const picks = choicePicks(choices, question);
    if (!picks) return null;
    if (text === undefined) return picks;
    if (!free) return null;
    return [...picks, free];
  }
  if (choices !== undefined) return null;
  if (choice !== undefined) {
    const pick = typeof choice === "string" ? pickOf(question, choice) : undefined;
    if (!pick) return null;
    if (text === undefined) return [pick];
    // Core takes one entry there, and it is free text because `text` is true only when the question is an isOther one.
    return free ? [`${optionLabel(question, choice as string)}: ${free}`] : null;
  }
  return free ? [free] : null;
}

/** Every offered choice id, distinct and known, as the picks in the question's option order. */
function choicePicks(choices: unknown, question: AskUserQuestion): string[] | null {
  if (!Array.isArray(choices) || choices.length === 0 || choices.some((pick) => typeof pick !== "string")) return null;
  const names = new Set(choices as string[]);
  if (names.size !== choices.length) return null;
  const picks = question.options
    .map((option, index) => (names.has(`c${index + 1}`) ? (option.value ?? option.label) : undefined))
    .filter((pick) => pick !== undefined);
  return picks.length === names.size ? (picks as string[]) : null;
}

/** Free text only when the question accepts it and it is not blank. */
function textAnswer(text: unknown, question: AskUserQuestion): string | null {
  if (text === undefined) return null;
  if (typeof text !== "string" || question.isOther !== true || !text.trim()) return null;
  return text.trim();
}

function optionLabel(question: AskUserQuestion, choice: string): string {
  const index = /^c(\d+)$/.exec(choice);
  return (index ? question.options[Number(index[1]) - 1] : undefined)?.label ?? choice;
}
