import { expect, test } from 'vitest'

import { InvalidCursorError, StoreBlobErrors } from '../src/index.js'

const cause = new Error('read failed')

type ErrorCase = Record<string, unknown> & { reason: keyof typeof StoreBlobErrors.definitions }

test.each([
  {
    error: new InvalidCursorError({ cause }),
    name: 'InvalidCursorError',
    message: 'Invalid cursor',
    cause,
    parent: Error,
    code: 'HZ02',
    reason: 'CURSOR_INVALID',
  },
] satisfies Array<ErrorCase>)('$name', (row) => {
  expect(StoreBlobErrors.is(row.error, row.reason)).toBe(true)
  expect(row.error.name).toBe(row.name)
  expect(row.error.message).toBe(row.message)
  expect(row.error.cause).toBe(row.cause)
  expect(row.error).toBeInstanceOf(row.parent)
  expect(row.error.code).toBe(row.code)
  expect(row.error.reason).toBe(row.reason)
  expect(row.error.data).toStrictEqual({ reason: row.reason })
})
