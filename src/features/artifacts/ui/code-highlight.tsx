/** Zero-dependency pure-React syntax highlighter for the read-only Artifact window. */

import { resolveLanguage, tokenize } from "./code-highlight-tokenize";

export interface CodeHighlightProps {
  content: string;
  language?: string;
}

export function CodeHighlight({ content, language }: CodeHighlightProps) {
  const lang = resolveLanguage(language);
  if (!lang) {
    return <code>{content}</code>;
  }
  const tokens = tokenize(content, lang);
  return (
    <code>
      {tokens.map((tok) =>
        tok.kind === "plain" ? (
          tok.text
        ) : (
          <span key={tok.start} className={`yui-art-tok--${tok.kind}`}>
            {tok.text}
          </span>
        ),
      )}
    </code>
  );
}
