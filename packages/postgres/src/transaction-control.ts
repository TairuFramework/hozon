import { type CompiledQuery, QueryNode } from 'kysely'

export type TransactionControl = 'none' | 'rollback' | 'unknown'

const CONTROL = /\b(?:abort|commit|end|prepare|rollback)\b/i
const LEADING_CONTROL = /^\s*(?:abort|commit|end|prepare|rollback)\b/i
const STATEMENT_CONTROL = /(?:^|;)\s*(?:abort|commit|end|prepare|rollback)\b/i
const LEADING_WORD = /^\s*[a-z(]/i
const PLAIN_ROLLBACK = /^\s*(?:abort|rollback)\s*;?\s*$/i
const PLAIN_COMMIT = /^\s*(?:commit|end)\s*;?\s*$/i
const DATA_STATEMENT = /^\s*(?:\(|(?:delete|insert|merge|select|table|update|values|with)\b)/i
const ROLLBACK_TO = /\brollback\s+(?:(?:transaction|work)\s+)?to\b/gi
const QUOTED = /'[^']*'|"[^"]*"/g
const UNSURE = /[\\$]|--|\/\*/

function sendsOneStatement(query: CompiledQuery): boolean {
  return QueryNode.is(query.query) || query.parameters.length > 0
}

function scan(text: string): TransactionControl {
  if (!CONTROL.test(text)) return 'none'
  if (PLAIN_ROLLBACK.test(text)) return 'rollback'
  if (UNSURE.test(text)) return 'unknown'
  const unquoted = text.replace(QUOTED, ' ')
  if (/['"]/.test(unquoted)) return 'unknown'
  return STATEMENT_CONTROL.test(unquoted.replace(ROLLBACK_TO, ' ')) ? 'unknown' : 'none'
}

export function getTransactionControl(query: CompiledQuery): TransactionControl {
  const text = query.sql
  return sendsOneStatement(query) && LEADING_WORD.test(text) && !LEADING_CONTROL.test(text)
    ? 'none'
    : scan(text)
}

export type StatementPosition = {
  control: TransactionControl
  inTransaction: boolean
}

export function isUndoneByError(text: string, position: StatementPosition): boolean {
  if (PLAIN_COMMIT.test(text)) return true
  return position.control === 'none' && (position.inTransaction || DATA_STATEMENT.test(text))
}
