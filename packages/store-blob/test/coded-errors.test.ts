import { expect, test } from 'vitest'

import { InvalidCursorError } from '../src/index.js'

const cause = new Error('read failed')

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
])('$name', (row) => {
  expect(row.error.name).toBe(row.name)
  expect(row.error.message).toBe(row.message)
  expect(row.error.cause).toBe(row.cause)
  expect(row.error).toBeInstanceOf(row.parent)
  expect(row.error.code).toBe(row.code)
  expect(row.error.reason).toBe(row.reason)
  expect(row.error.data).toStrictEqual({ reason: row.reason })
})
