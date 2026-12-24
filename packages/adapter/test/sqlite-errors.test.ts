import { expect, test } from 'vitest'

import { AdapterErrors, fromSQLiteError } from '../src/index.js'

test.each([
  { resultCode: 5, name: 'SQLITE_BUSY', reason: 'DATABASE_BUSY' },
  { resultCode: 261, name: 'SQLITE_BUSY_RECOVERY', reason: 'DATABASE_BUSY' },
  { resultCode: 773, name: 'SQLITE_BUSY_TIMEOUT', reason: 'DATABASE_BUSY' },
  { resultCode: 6, name: 'SQLITE_LOCKED', reason: 'DATABASE_BUSY' },
  { resultCode: 262, name: 'SQLITE_LOCKED_SHAREDCACHE', reason: 'DATABASE_BUSY' },
  { resultCode: 517, name: 'SQLITE_BUSY_SNAPSHOT', reason: 'TRANSACTION_CONFLICT' },
] as const)('reports $name as $reason', ({ resultCode, reason }) => {
  const cause = new Error('database is locked')
  const error = fromSQLiteError(cause, resultCode)
  expect(AdapterErrors.isDirect(error, reason)).toBe(true)
  expect(error).toMatchObject({ code: 'HZ08', message: 'database is locked', cause })
})

test.each([1, 8, 10, 11, 13, 19, 2067, 3850])('keeps the error for result code %d', (code) => {
  const cause = new Error('database is locked')
  expect(fromSQLiteError(cause, code)).toBe(cause)
})
