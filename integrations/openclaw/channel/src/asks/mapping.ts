// The mapping between a core question record and the push-transport Ask frames: record to `ask`, Answer to record answers.
import type { QuestionOption, QuestionRecord } from "../gateway/questions.js";
import type { Frame } from "../transport/frames.js";

/** The record as one `ask` frame, or null when it cannot be shown to the client. */
export function recordToAsk(record: QuestionRecord): Frame | null {
  if (!record || typeof record !== "object" || record.status !== "pending" || !record.questions?.length) return null;
  if (record.questions.some((question) => question.isSecret === true)) return null;
  const questions = record.questions.map((question, index) => {
    const described = question.options.filter((option) => typeof option.description === "string" && option.description);
    const prompt = [
      question.header ? `**${question.header}**` : "",
      question.question,
      described.length ? described.map(bullet).join("\n") : "",
      question.url && !question.question.includes(question.url) ? question.url : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    return {
      id: `q${index + 1}`,
      prompt,
      choices: question.options.map((option, choice) => ({ id: `c${choice + 1}`, label: option.label })),
      ...(question.multiSelect === true ? { multiple: true } : {}),
      text: question.isOther === true,
    };
  });
  return { type: "ask", ask: { ask_id: record.id, questions }, expires_at: record.expiresAtMs };
}

function bullet(option: QuestionOption): string {
  return `- **${option.label}**: ${option.description}`;
}