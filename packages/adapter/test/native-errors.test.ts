import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

import { AdapterErrors, fromNativeError, NATIVE_ERROR_REASONS } from '../src/index.js'

test.each([
  {
    message: 'HOZON_SQLITE: SQLite: no such table: documents',
    reason: 'SQLITE_FAILED',
    code: 'HZ01',
  },
  {
    message: 'HOZON_ADMISSION_EXPIRED: admission 3 expired\ncaller stack:\n at write()',
    reason: 'ADMISSION_EXPIRED',
    code: 'HZ08',
  },
  {
    message: 'HOZON_DATABASE_BUSY: SQLite: database is locked',
    reason: 'DATABASE_BUSY',
    code: 'HZ08',
  },
  {
    message: 'HOZON_TRANSACTION_CONFLICT: SQLite: database is locked',
    reason: 'TRANSACTION_CONFLICT',
    code: 'HZ08',
  },
] as const)(
  'keeps the full native text and the original error for $reason',
  ({ message, reason, code }) => {
    const native = new Error(message)
    const error = fromNativeError(native)
    expect(AdapterErrors.is(error, reason)).toBe(true)
    expect(error).toMatchObject({ code, message, cause: native })
  },
)

test.each([
  new Error('no such table: documents'),
  new Error('HOZON_UNHEARD_OF: text'),
  new Error('failed: HOZON_CLOSED: database is closed'),
  AdapterErrors.create('DATABASE_CLOSED', { message: 'HOZON_CLOSED: database is closed' }),
  'HOZON_CLOSED: database is closed',
  null,
])('returns anything else unchanged (%s)', (value) => {
  expect(fromNativeError(value)).toBe(value)
})

test('declares a reason for every native prefix', () => {
  const file = new URL('../../../crates/hozon-sqlite/error-prefixes.json', import.meta.url)
  expect(Object.keys(NATIVE_ERROR_REASONS).toSorted()).toEqual(
    JSON.parse(readFileSync(file, 'utf8')),
  )
})
