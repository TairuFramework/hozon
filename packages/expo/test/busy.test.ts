import { AdapterErrors } from '@hozon/adapter'
import type { SQLiteDatabase } from 'expo-sqlite'
import { Kysely, sql } from 'kysely'
import { expect, test } from 'vitest'

import { ExpoDialect } from '../src/driver.js'
import { applyEncryptionKey } from '../src/encryption.js'

const CODE = 'ERR_INTERNAL_SQLITE_ERROR'
const IOS = "Calling the 'runAsync' function has failed\n→ Caused by: "
const ANDROID = "Call to function 'NativeStatement.runAsync' has been rejected.\n→ Caused by: "

function expoError(message: string, code: string = CODE): Error {
  return Object.assign(new Error(message), { code })
}

function open(fail: (source: string) => Error | undefined, isInTransaction = () => true) {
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
    isInTransactionAsync: async () => isInTransaction(),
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
  { controls: ['commit'] },
  { controls: ['; END TRANSACTION'] },
  { controls: ['/* done */ commit'] },
  { controls: ['rollback'] },
  { controls: ['commit', 'begin'] },
])('a busy statement after raw $controls keeps its error', async ({ controls }) => {
  const cause = expoError(`${IOS}Error code 5: database is locked`)
  let failing = false
  const { db } = open((source) => (failing && source.startsWith('insert') ? cause : undefined))
  const insert = (source: typeof db) => source.insertInto('items').values({ id: 1 }).execute()
  const run = db.transaction().execute(async (trx) => {
    for (const control of controls) await sql.raw(control).execute(trx)
    failing = true
    await insert(trx)
  })
  await expect(run).rejects.toBe(cause)
  for (const next of [insert(db), db.transaction().execute(insert)]) {
    const error = await next.catch((failure: unknown) => failure)
    expect(AdapterErrors.isDirect(error, 'DATABASE_BUSY')).toBe(true)
  }
})

test.each([
  'rollback to savepoint attempt',
  'ROLLBACK TRANSACTION TO attempt',
  `select 'commit'`,
  'select case when true then 1 end',
])('a busy statement after raw %s is converted', async (statement) => {
  const cause = expoError(`${IOS}Error code 5: database is locked`)
  const { db } = open((source) => (source.startsWith('insert') ? cause : undefined))
  const error = await db
    .transaction()
    .execute(async (trx) => {
      await sql.raw(statement).execute(trx)
      await trx.insertInto('items').values({ id: 1 }).execute()
    })
    .catch((failure: unknown) => failure)
  expect(AdapterErrors.isDirect(error, 'DATABASE_BUSY')).toBe(true)
})

test('a busy statement keeps its error when SQLite has already ended the transaction', async () => {
  const cause = expoError(`${IOS}Error code 5: database is locked`)
  const { db } = open(
    (source) => (source.startsWith('insert') ? cause : undefined),
    () => false,
  )
  const run = db.transaction().execute((trx) => {
    return trx.insertInto('items').values({ id: 1 }).execute()
  })
  await expect(run).rejects.toBe(cause)
})

test('a locked file is reported while the encryption key is checked', () => {
  const cause = expoError(`${ANDROID}Error code 5: database is locked`)
  const database = {
    execSync: () => {},
    getFirstSync: (source: string) => {
      if (source.startsWith('SELECT')) throw cause
      return { cipher_version: '4.6.1 community' }
    },
  } as unknown as SQLiteDatabase
  let error: unknown
  try {
    applyEncryptionKey(database, new Uint8Array(32))
  } catch (failure) {
    error = failure
  }
  expect(AdapterErrors.isDirect(error, 'DATABASE_BUSY')).toBe(true)
  expect(error).toMatchObject({ cause })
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
