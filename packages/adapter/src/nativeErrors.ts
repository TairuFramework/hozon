import { findCodedErrors } from '@sozai/error'

import { type AdapterErrorReason, AdapterErrors } from './error-registry.js'

export const NATIVE_ERROR_REASONS = {
  HOZON_SQLITE: 'SQLITE_FAILED',
  HOZON_DATABASE_BUSY: 'DATABASE_BUSY',
  HOZON_TRANSACTION_CONFLICT: 'TRANSACTION_CONFLICT',
  HOZON_IO: 'IO_FAILED',
  HOZON_JOB_PANIC: 'JOB_PANIC',
  HOZON_JOB_ENDED_TRANSACTION: 'JOB_ENDED_TRANSACTION',
  HOZON_PANIC: 'BOUNDARY_PANIC',
  HOZON_INVALID_TRANSACTION: 'INVALID_TRANSACTION',
  HOZON_INVALID_INPUT: 'INVALID_INPUT',
  HOZON_ADMISSION_EXPIRED: 'ADMISSION_EXPIRED',
  HOZON_ALREADY_OPEN: 'DATABASE_ALREADY_OPEN',
  HOZON_SYNC_READ_BUSY: 'SYNC_READ_BUSY',
  HOZON_WORKER_STOPPED: 'WORKER_STOPPED',
  HOZON_CLOSED: 'DATABASE_CLOSED',
  HOZON_SYNC_READ_TRANSACTION: 'SYNC_READ_TRANSACTION',
} as const satisfies Record<string, AdapterErrorReason>

export function fromNativeError(error: unknown): unknown {
  if (!(error instanceof Error) || findCodedErrors(error).length > 0) return error

  const prefix = /^(HOZON_[A-Z_]+): /.exec(error.message)?.[1]
  if (!prefix || !Object.hasOwn(NATIVE_ERROR_REASONS, prefix)) return error

  const reason = NATIVE_ERROR_REASONS[prefix as keyof typeof NATIVE_ERROR_REASONS]
  return AdapterErrors.create(reason, { message: error.message, cause: error })
}
