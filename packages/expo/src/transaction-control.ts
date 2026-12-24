const CONTROL = /\b(?:commit|end|rollback)\b/i
const LEADING_CONTROL = /^[\s;]*(?:commit|end|rollback)\b/i
const LEADING_ROLLBACK_TO = /^[\s;]*rollback\s+(?:transaction\s+)?to\b/i
const LEADING_WORD = /^[\s;]*[a-z]/i

export function mayEndTransaction(text: string): boolean {
  if (!LEADING_WORD.test(text)) return CONTROL.test(text)
  return LEADING_CONTROL.test(text) && !LEADING_ROLLBACK_TO.test(text)
}
