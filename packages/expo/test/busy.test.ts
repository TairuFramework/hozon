import { AdapterErrors } from '@hozon/adapter'
import type { SQLiteDatabase } from 'expo-sqlite'
import { Kysely, sql } from 'kysely'
import { expect, test } from 'vitest'

import { ExpoDialect } from '../src/driver.js'

const CODE = 'ERR_INTERNAL_SQLITE_ERROR'
const IOS = "Calling the 'runAsync' function has failed\n→ Caused by: "
const ANDROID = "Call to function 'NativeStatement.runAsync' has been rejected.\n→ Caused by: "

function expoError(message: string, code: string = CODE): Error {
  return Object.assign(new Error(message), { code })
}

function open(fail: (source: string) => Error | undefined) {
  const sent: Array<string> = []
  const run = async (source: string) => {
    sent.push(source)
    const error = fail(source)
    if (error) throw error
  }
  const database = {
    getAllAsync: async (source: string) => {
      await run(source)
      return []
    },
    runAsync: async (source: string) => {
      await run(source)
      return { changes: 1, lastInsertRowId: 1 }
    },
  } as unknown as SQLiteDatabase
  const dialect = new ExpoDialect({ database, destroy: async () => {} })
  return { db: new Kysely<{ items: { id: number } }>({ dialect }), sent }
}

test.each([
  { message: 'Error code 5: database is locked', reason: 'DATABASE_BUSY' },
  { message: 'Error code 6: database table is locked', reason: 'DATABASE_BUSY' },
  { message: 'Error code 261: database is locked', reason: 'DATABASE_BUSY' },
  { message: 'Error code 517: database is locked', reason: 'TRANSACTION_CONFLICT' },
] as const)('converts "$message" from every platform', async ({ message, reason }) => {
  for (const text of [message, IOS + message, ANDROID + message]) {
    const cause = expoError(text)
    const { db } = open(() => cause)
    for (const run of [
      () => db.insertInto('items').values({ id: 1 }).execute(),
      () => db.selectFrom('items').selectAll().execute(),
      () => sql`select 1`.execute(db),
      () => db.transaction().execute(async () => {}),
    ]) {
      const error = await run().catch((failure: unknown) => failure)
      expect(AdapterErrors.isDirect(error, reason)).toBe(true)
      expect(error).toMatchObject({ code: 'HZ08', message: text, cause })
    }
  }
})

test('a busy COMMIT is rolled back and reported', async () => {
  const cause = expoError(`${ANDROID}Error code 5: database is locked`)
  const { db, sent } = open((source) => (source === 'commit' ? cause : undefined))
  const error = await db
    .transaction()
    .execute(async () => {})
    .catch((failure: unknown) => failure)
  expect(AdapterErrors.isDirect(error, 'DATABASE_BUSY')).toBe(true)
  expect(sent).toEqual(['begin transaction', 'commit', 'rollback'])
})

test.each([
  expoError(`${IOS}Error code 19: UNIQUE constraint failed: items.id`),
  expoError(`${IOS}Error code 1: near "Error code 5: x": syntax error`),
  expoError(`${IOS}Error code 1: no such column: → Caused by: Error code 5: x`),
  expoError('Error code 5: database is locked', 'ERR_OTHER'),
  expoError('database is locked'),
  new Error('Error code 5: database is locked'),
])('keeps other errors (%s)', async (cause) => {
  const { db } = open(() => cause)
  await expect(db.insertInto('items').values({ id: 1 }).execute()).rejects.toBe(cause)
})
