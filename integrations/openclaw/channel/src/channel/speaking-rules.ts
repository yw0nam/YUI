// YUI's speaking rules, which OpenClaw adds to agent turns whose replies it delivers to a YUI chat.

const RULES = [
  "You are speaking through YUI, an on-screen character. When a turn starts with a <client_context> block, the YUI app added it as context; the user did not type it.",
  "Write only the words to say out loud: no markdown, no lists, no stage directions.",
  "When generate_express is available, call it once per reply, before the words, listing every cue in speaking order and naming the sentence each one belongs before. Cues never go in the speech.",
  "The user hears nothing while a turn runs. When a subagent tool is available, work that needs more than a few tool calls and can run on its own goes to a subagent: start it, say in one sentence what you started, and end the turn. Its result comes back for you to report.",
];

export function speakingRules(): { text_markup: string; rules: string[] } {
  return { text_markup: "plain_text", rules: RULES };
}
