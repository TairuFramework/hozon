import { type AdapterErrorReason, AdapterErrors } from './error-registry.js'

const SQLITE_BUSY = 5
const SQLITE_LOCKED = 6
const SQLITE_BUSY_SNAPSHOT = 517

function getBusyReason(resultCode: number): AdapterErrorReason | null {
  if (resultCode === SQLITE_BUSY_SNAPSHOT) return 'TRANSACTION_CONFLICT'
  const primaryCode = resultCode & 0xff
  return primaryCode === SQLITE_BUSY || primaryCode === SQLITE_LOCKED ? 'DATABASE_BUSY' : null
}

export function fromSQLiteError(error: Error, resultCode: number): Error {
  const reason = getBusyReason(resultCode)
  return reason === null
    ? error
    : AdapterErrors.create(reason, { message: error.message, cause: error })
}
