import { type AdapterErrorReason, AdapterErrors } from '@hozon/adapter'
import postgres from 'postgres'

const LOST_CODES = new Set(['CONNECTION_CLOSED', 'CONNECTION_DESTROYED'])

const CONNECT_CODES = new Set([
  ...LOST_CODES,
  'CONNECTION_ENDED',
  'CONNECT_TIMEOUT',
  'QUEUE_TIMEOUT',
  'EADDRNOTAVAIL',
  'EAI_AGAIN',
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTDOWN',
  'EHOSTUNREACH',
  'ENETDOWN',
  'ENETRESET',
  'ENETUNREACH',
  'ENOENT',
  'ENOTFOUND',
  'EPIPE',
  'ETIMEDOUT',
])

const CONNECT_SQLSTATE = /^(?:08|57P|53300)/

const BUSY_REASONS = new Map<string, AdapterErrorReason>([
  ['40001', 'TRANSACTION_CONFLICT'],
  ['40P01', 'TRANSACTION_CONFLICT'],
  ['55P03', 'DATABASE_BUSY'],
])

type ErrorWithCode = Error & { code: string }

function hasCode(error: unknown): error is ErrorWithCode {
  return error instanceof Error && 'code' in error && typeof error.code === 'string'
}

function isConnectionLost(error: ErrorWithCode): boolean {
  if (error instanceof postgres.PostgresError) {
    return error.severity === 'FATAL' || error.severity === 'PANIC'
  }
  if (error.code === 'QUERY_TIMEOUT') {
    return hasCode(error.cause) && error.cause.code === 'CANCEL_UNANSWERED'
  }
  return LOST_CODES.has(error.code)
}

function isConnectFailure(error: ErrorWithCode): boolean {
  return error instanceof postgres.PostgresError
    ? CONNECT_SQLSTATE.test(error.code)
    : CONNECT_CODES.has(error.code)
}

function toCodedError(error: Error, reason: AdapterErrorReason): Error {
  return AdapterErrors.create(reason, { message: error.message, cause: error })
}

export function fromConnectError(error: unknown): unknown {
  return hasCode(error) && isConnectFailure(error)
    ? toCodedError(error, 'CONNECTION_FAILED')
    : error
}

export type StatementContext = {
  transactionUndone: boolean
  statementUndone: boolean
}

export function fromStatementError(error: unknown, context: StatementContext): unknown {
  if (!hasCode(error)) return error
  if (isConnectionLost(error)) {
    return toCodedError(error, context.transactionUndone ? 'TRANSACTION_LOST' : 'CONNECTION_LOST')
  }
  const reason = error instanceof postgres.PostgresError ? BUSY_REASONS.get(error.code) : undefined
  return reason !== undefined && context.statementUndone ? toCodedError(error, reason) : error
}
