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

export function fromStatementError(error: unknown, reason: AdapterErrorReason): unknown {
  return hasCode(error) && isConnectionLost(error) ? toCodedError(error, reason) : error
}
