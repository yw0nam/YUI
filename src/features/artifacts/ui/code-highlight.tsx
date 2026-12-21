/** Zero-dependency pure-React syntax highlighter for the read-only Artifact window. */

type LangFamily = "js" | "py" | "sql" | "rust" | "go" | "json" | "sh" | "yaml" | "css";
type TokenKind = "plain" | "kw" | "str" | "cmt" | "num";

interface CodeToken {
  kind: TokenKind;
  text: string;
  start: number;
}

const LANGUAGE_MAP: Readonly<Record<string, LangFamily>> = {
  js: "js",
  javascript: "js",
  ts: "js",
  typescript: "js",
  tsx: "js",
  jsx: "js",
  py: "py",
  python: "py",
  sql: "sql",
  rust: "rust",
  rs: "rust",
  go: "go",
  json: "json",
  sh: "sh",
  bash: "sh",
  yaml: "yaml",
  yml: "yaml",
  css: "css",
};

const KEYWORDS: Readonly<Record<LangFamily, ReadonlySet<string>>> = {
  js: new Set([
    "as",
    "async",
    "await",
    "break",
    "case",
    "catch",
    "class",
    "const",
    "continue",
    "default",
    "delete",
    "do",
    "else",
    "enum",
    "export",
    "extends",
    "false",
    "finally",
    "for",
    "from",
    "function",
    "if",
    "implements",
    "import",
    "in",
    "instanceof",
    "interface",
    "let",
    "new",
    "null",
    "of",
    "private",
    "protected",
    "public",
    "readonly",
    "return",
    "static",
    "super",
    "switch",
    "this",
    "throw",
    "true",
    "try",
    "type",
    "typeof",
    "undefined",
    "var",
    "void",
    "while",
    "yield",
  ]),
  py: new Set([
    "False",
    "None",
    "True",
    "and",
    "as",
    "assert",
    "async",
    "await",
    "break",
    "class",
    "continue",
    "def",
    "del",
    "elif",
    "else",
    "except",
    "finally",
    "for",
    "from",
    "global",
    "if",
    "import",
    "in",
    "is",
    "lambda",
    "nonlocal",
    "not",
    "or",
    "pass",
    "raise",
    "return",
    "try",
    "while",
    "with",
    "yield",
  ]),
  sql: new Set([
    "add",
    "all",
    "alter",
    "analyze",
    "and",
    "as",
    "asc",
    "begin",
    "between",
    "bigint",
    "boolean",
    "by",
    "case",
    "cast",
    "check",
    "column",
    "commit",
    "concurrently",
    "constraint",
    "create",
    "cross",
    "default",
    "delete",
    "desc",
    "distinct",
    "drop",
    "else",
    "end",
    "exists",
    "explain",
    "false",
    "foreign",
    "from",
    "full",
    "function",
    "group",
    "having",
    "if",
    "ilike",
    "in",
    "index",
    "inner",
    "insert",
    "int",
    "integer",
    "into",
    "is",
    "join",
    "jsonb",
    "key",
    "left",
    "like",
    "limit",
    "not",
    "null",
    "numeric",
    "offset",
    "on",
    "or",
    "order",
    "outer",
    "primary",
    "references",
    "returning",
    "right",
    "rollback",
    "select",
    "set",
    "table",
    "text",
    "then",
    "timestamp",
    "timestamptz",
    "trigger",
    "true",
    "union",
    "unique",
    "update",
    "uuid",
    "values",
    "varchar",
    "view",
    "when",
    "where",
    "with",
  ]),
  rust: new Set([
    "as",
    "async",
    "await",
    "break",
    "const",
    "continue",
    "crate",
    "dyn",
    "else",
    "enum",
    "extern",
    "false",
    "fn",
    "for",
    "if",
    "impl",
    "in",
    "let",
    "loop",
    "match",
    "mod",
    "move",
    "mut",
    "pub",
    "ref",
    "return",
    "self",
    "Self",
    "static",
    "struct",
    "super",
    "trait",
    "true",
    "type",
    "unsafe",
    "use",
    "where",
    "while",
  ]),
  go: new Set([
    "break",
    "case",
    "chan",
    "const",
    "continue",
    "default",
    "defer",
    "else",
    "fallthrough",
    "false",
    "for",
    "func",
    "go",
    "goto",
    "if",
    "import",
    "interface",
    "map",
    "nil",
    "package",
    "range",
    "return",
    "select",
    "struct",
    "switch",
    "true",
    "type",
    "var",
  ]),
  json: new Set(["false", "null", "true"]),
  sh: new Set([
    "case",
    "do",
    "done",
    "elif",
    "else",
    "esac",
    "export",
    "fi",
    "for",
    "function",
    "if",
    "in",
    "local",
    "readonly",
    "return",
    "then",
    "until",
    "while",
  ]),
  yaml: new Set(["false", "no", "null", "off", "on", "true", "yes"]),
  css: new Set([
    "@charset",
    "@container",
    "@font-face",
    "@import",
    "@keyframes",
    "@layer",
    "@media",
    "@property",
    "@supports",
    "and",
    "from",
    "not",
    "only",
    "or",
    "to",
  ]),
};

function resolveLanguage(language?: string): LangFamily | null {
  if (!language) return null;
  const key = language.trim().toLowerCase();
  return LANGUAGE_MAP[key] ?? null;
}

/** Whether `language` matches a supported lightweight highlighting grammar. */
export function isKnownCodeLanguage(language?: string): boolean {
  return resolveLanguage(language) !== null;
}

function isIdentStart(ch: string, lang: LangFamily): boolean {
  const c = ch.charCodeAt(0);
  if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95) return true;
  if (lang === "css" && (ch === "@" || ch === "-")) return true;
  return false;
}

function isIdentPart(ch: string, lang: LangFamily): boolean {
  const c = ch.charCodeAt(0);
  if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95) {
    return true;
  }
  if (lang === "css" && ch === "-") return true;
  return false;
}

function isDigit(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return c >= 48 && c <= 57;
}

function readLineComment(src: string, start: number): number {
  let i = start;
  while (i < src.length && src[i] !== "\n") i++;
  return i;
}

function readBlockComment(src: string, start: number): number {
  const end = src.indexOf("*/", start + 2);
  return end === -1 ? src.length : end + 2;
}

function readQuoted(src: string, start: number, quote: string, multiline: boolean): number {
  let i = start + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\\" && quote !== "`") {
      i += 2;
      continue;
    }
    if (ch === "\\" && quote === "`") {
      i += 2;
      continue;
    }
    if (ch === quote) return i + 1;
    if (!multiline && ch === "\n") return i;
    i++;
  }
  return src.length;
}

function readTripleQuoted(src: string, start: number, quote: string): number {
  const triple = quote + quote + quote;
  let i = start + 3;
  while (i < src.length) {
    if (src[i] === "\\") {
      i += 2;
      continue;
    }
    if (src.startsWith(triple, i)) return i + 3;
    i++;
  }
  return src.length;
}

function readNumber(src: string, start: number, lang: LangFamily): number {
  let i = start;
  if (src[i] === "0" && (src[i + 1] === "x" || src[i + 1] === "X")) {
    i += 2;
    while (i < src.length && /[0-9a-fA-F_]/.test(src[i]!)) i++;
    return i;
  }
  while (i < src.length && (isDigit(src[i]!) || src[i] === "_")) i++;
  if (src[i] === "." && i + 1 < src.length && isDigit(src[i + 1]!)) {
    i++;
    while (i < src.length && (isDigit(src[i]!) || src[i] === "_")) i++;
  }
  if ((src[i] === "e" || src[i] === "E") && i + 1 < src.length) {
    let exp = i + 1;
    if (src[exp] === "+" || src[exp] === "-") exp++;
    if (exp < src.length && isDigit(src[exp]!)) {
      i = exp + 1;
      while (i < src.length && isDigit(src[i]!)) i++;
    }
  }
  if (lang === "css") {
    while (i < src.length && /[a-zA-Z%]/.test(src[i]!)) i++;
  }
  return i;
}

function tokenize(src: string, lang: LangFamily): CodeToken[] {
  const tokens: CodeToken[] = [];
  const keywords = KEYWORDS[lang];
  const caseInsensitiveKw = lang === "sql" || lang === "yaml" || lang === "css";
  const hasSlashLineComment = lang === "js" || lang === "rust" || lang === "go";
  const hasBlockComment =
    lang === "js" || lang === "rust" || lang === "go" || lang === "sql" || lang === "css";
  const hasHashComment = lang === "py" || lang === "sh" || lang === "yaml";
  const hasDashComment = lang === "sql";

  let plainStart = 0;
  let i = 0;

  function flushPlain(upTo: number): void {
    if (upTo > plainStart) {
      tokens.push({ kind: "plain", text: src.slice(plainStart, upTo), start: plainStart });
    }
  }

  function push(kind: Exclude<TokenKind, "plain">, start: number, end: number): void {
    flushPlain(start);
    tokens.push({ kind, text: src.slice(start, end), start });
    plainStart = end;
    i = end;
  }

  while (i < src.length) {
    const ch = src[i]!;
    const next = src[i + 1];

    // Comments
    if (hasSlashLineComment && ch === "/" && next === "/") {
      push("cmt", i, readLineComment(src, i + 2));
      continue;
    }
    if (hasBlockComment && ch === "/" && next === "*") {
      push("cmt", i, readBlockComment(src, i));
      continue;
    }
    if (hasDashComment && ch === "-" && next === "-") {
      push("cmt", i, readLineComment(src, i + 2));
      continue;
    }
    if (hasHashComment && ch === "#") {
      push("cmt", i, readLineComment(src, i + 1));
      continue;
    }

    // Strings
    if (lang === "py" && (ch === '"' || ch === "'") && next === ch && src[i + 2] === ch) {
      push("str", i, readTripleQuoted(src, i, ch));
      continue;
    }
    if (ch === '"' || (ch === "'" && lang !== "json" && lang !== "rust")) {
      push("str", i, readQuoted(src, i, ch, false));
      continue;
    }
    if (ch === "`" && (lang === "js" || lang === "go")) {
      push("str", i, readQuoted(src, i, "`", true));
      continue;
    }

    // Numbers (when not immediately following an identifier character)
    if (isDigit(ch) && (i === 0 || !isIdentPart(src[i - 1]!, lang))) {
      push("num", i, readNumber(src, i, lang));
      continue;
    }

    // Identifiers and keywords
    if (isIdentStart(ch, lang)) {
      let end = i + 1;
      while (end < src.length && isIdentPart(src[end]!, lang)) end++;
      const word = src.slice(i, end);
      const lookup = caseInsensitiveKw ? word.toLowerCase() : word;
      if (keywords.has(lookup)) {
        push("kw", i, end);
        continue;
      }
      i = end;
      continue;
    }

    i++;
  }

  flushPlain(src.length);
  return tokens;
}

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
