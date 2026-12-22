import { defineErrors } from '@sozai/error'

export const AdapterErrors = defineErrors('HZ', {
  SQLITE_FAILED: 'internal',
  IO_FAILED: 'internal',
  JOB_PANIC: 'internal',
  JOB_ENDED_TRANSACTION: 'internal',
  BOUNDARY_PANIC: 'internal',
  INVALID_TRANSACTION: 'invalid',
  INVALID_INPUT: 'invalid',
  ADMISSION_EXPIRED: 'unavailable',
  DATABASE_ALREADY_OPEN: 'unavailable',
  SYNC_READ_BUSY: 'unavailable',
  WORKER_STOPPED: 'outcomeUnknown',
  DATABASE_CLOSED: 'cancelled',
  SYNC_READ_TRANSACTION: 'unsupported',
})

export type AdapterErrorReason = keyof typeof AdapterErrors.definitions
