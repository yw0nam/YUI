/** Korean particles: picks the form that follows a word from the word's last syllable. */

/** The neutral pairs the Korean dictionary writes after a placeholder: [after a final consonant, after a vowel]. */
const PAIRS: Record<string, readonly [string, string]> = {
  "이(가)": ["이", "가"],
  "은(는)": ["은", "는"],
  "을(를)": ["을", "를"],
};

const HANGUL_FIRST = 0xac00;
const HANGUL_LAST = 0xd7a3;
const FINALS_PER_VOWEL = 28;

/** The form of `pair` after `word`; the pair itself when the word does not end in a Hangul syllable. */
export function particleAfter(word: string, pair: string): string {
  const last = word.normalize("NFC").slice(-1).charCodeAt(0);
  const forms = PAIRS[pair];
  if (!forms || !(last >= HANGUL_FIRST && last <= HANGUL_LAST)) return pair;
  return (last - HANGUL_FIRST) % FINALS_PER_VOWEL === 0 ? forms[1] : forms[0];
}
