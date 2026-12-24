import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { AdapterErrors } from '@hozon/adapter'
import { Kysely, sql } from 'kysely'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { NodeSQLiteAdapter, type SQLitePragmas } from '../src/index.js'

type Items = { items: { id: number } }

let directory: string
let file: string
let other: DatabaseSync
const opened: Array<Kysely<Items>> = []

async function open(journalMode: SQLitePragmas['journalMode'] = 'wal'): Promise<Kysely<Items>> {
  const adapter = new NodeSQLiteAdapter({
    database: file,
    pragmas: { busyTimeout: 20, journalMode },
  })
  await adapter.prepare()
  const db = new Kysely<Items>({ dialect: adapter.dialect })
  opened.push(db)
  await sql`create table if not exists items (id integer primary key)`.execute(db)
  return db
}

function insert(db: Kysely<Items>, id: number): Promise<unknown> {
  return db.insertInto('items').values({ id }).execute()
}

async function rejection(run: Promise<unknown>): Promise<unknown> {
  return await run.then(
    () => expect.fail('Expected a rejection'),
    (error: unknown) => error,
  )
}

function storedIDs(): Array<unknown> {
  return other
    .prepare('select id from items order by id')
    .all()
    .map((row) => row.id)
}

function expectBusy(error: unknown, errcode = 5): void {
  expect(error).toMatchObject({
    code: 'HZ08',
    data: { reason: errcode === 517 ? 'TRANSACTION_CONFLICT' : 'DATABASE_BUSY' },
    cause: { code: 'ERR_SQLITE_ERROR', errcode },
  })
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'hozon-busy-'))
  file = join(directory, 'items.db')
  other = new DatabaseSync(file)
})

afterEach(async () => {
  await Promise.all(opened.splice(0).map((db) => db.destroy()))
  other.close()
  await rm(directory, { recursive: true, force: true })
})

test('a write lock held elsewhere stops a single statement', async () => {
  const db = await open()
  other.exec('begin immediate')
  expectBusy(await rejection(insert(db, 1)))
  other.exec('rollback')
  expect(storedIDs()).toEqual([])
  await insert(db, 1)
  expect(storedIDs()).toEqual([1])
})

test('a write lock held elsewhere stops a transaction', async () => {
  const db = await open()
  const attempt = (): Promise<unknown> => {
    return db.transaction().execute(async (trx) => {
      await trx.selectFrom('items').selectAll().execute()
      await insert(trx, 1)
      await insert(trx, 2)
    })
  }
  other.exec('begin immediate')
  expectBusy(await rejection(attempt()))
  other.exec('rollback')
  expect(storedIDs()).toEqual([])
  await attempt()
  expect(storedIDs()).toEqual([1, 2])
})

test('a stale snapshot is a conflict and a new transaction succeeds', async () => {
  const db = await open()
  let competing = true
  const attempt = (): Promise<unknown> => {
    return db.transaction().execute(async (trx) => {
      await trx.selectFrom('items').selectAll().execute()
      if (competing) other.exec('insert into items values (1)')
      competing = false
      await insert(trx, 2)
    })
  }
  expectBusy(await rejection(attempt()), 517)
  expect(storedIDs()).toEqual([1])
  await attempt()
  expect(storedIDs()).toEqual([1, 2])
})

test('a transaction that continues after a busy statement stores only the other statements', async () => {
  const db = await open()
  await db.transaction().execute(async (trx) => {
    await sql`savepoint attempt`.execute(trx)
    other.exec('begin immediate')
    expectBusy(await rejection(insert(trx, 1)))
    await sql`rollback to attempt`.execute(trx)
    expectBusy(await rejection(insert(trx, 2)))
    other.exec('rollback')
    await insert(trx, 3)
  })
  expect(storedIDs()).toEqual([3])
})

test('a busy COMMIT stores nothing and the transaction can run again', async () => {
  const db = await open('delete')
  const attempt = (): Promise<unknown> => db.transaction().execute((trx) => insert(trx, 1))
  other.exec('begin; select * from items')
  expectBusy(await rejection(attempt()))
  other.exec('commit')
  expect(storedIDs()).toEqual([])
  await attempt()
  expect(storedIDs()).toEqual([1])
})

test('a busy COMMIT leaves the transaction open for the same COMMIT', async () => {
  const db = await open('delete')
  await db.connection().execute(async (connection) => {
    await sql`begin`.execute(connection)
    await insert(connection, 1)
    other.exec('begin; select * from items')
    expectBusy(await rejection(sql`commit`.execute(connection)))
    expect(storedIDs()).toEqual([])
    other.exec('commit')
    await sql`commit`.execute(connection)
  })
  expect(storedIDs()).toEqual([1])
})

test.each([
  { controls: ['commit'], stored: [1, 9] },
  { controls: ['/* done */ commit'], stored: [1, 9] },
  { controls: ['commit', 'begin'], stored: [1, 9] },
  { controls: ['rollback'], stored: [9] },
])('a busy statement after raw $controls keeps its error', async ({ controls, stored }) => {
  const db = await open()
  let failure: unknown
  const error = await rejection(
    db.transaction().execute(async (trx) => {
      await insert(trx, 1)
      for (const control of controls) await sql.raw(control).execute(trx)
      other.exec('begin immediate; insert into items values (9)')
      failure = await rejection(insert(trx, 2))
      throw failure
    }),
  )
  expect(AdapterErrors.hasCategory(error, 'unavailable')).toBe(false)
  other.exec('commit')
  expect(failure).toMatchObject({ code: 'ERR_SQLITE_ERROR', errcode: 5 })
  expect(storedIDs()).toEqual(stored)
  other.exec('begin immediate')
  expectBusy(await rejection(insert(db, 3)))
  expectBusy(await rejection(db.transaction().execute((trx) => insert(trx, 3))))
  other.exec('rollback')
})

test('a statement that rolled back its transaction leaves later busy errors plain', async () => {
  const db = await open()
  await insert(db, 1)
  let failure: unknown
  await rejection(
    db.transaction().execute(async (trx) => {
      await insert(trx, 2)
      await rejection(sql`insert or rollback into items values (1)`.execute(trx))
      await insert(trx, 3)
      other.exec('begin immediate')
      failure = await rejection(insert(trx, 4))
      throw failure
    }),
  )
  other.exec('rollback')
  expect(failure).toMatchObject({ code: 'ERR_SQLITE_ERROR', errcode: 5 })
  expect(storedIDs()).toEqual([1, 3])
})

test('a controlled transaction holds the connection after a busy COMMIT until its rollback', async () => {
  const db = await open('delete')
  const trx = await db.startTransaction().execute()
  await insert(trx, 1)
  other.exec('begin; select * from items')
  expectBusy(await rejection(trx.commit().execute()))
  other.exec('commit')
  await expect(trx.commit().execute()).rejects.toThrow('Transaction is in an unknown state')
  let started = false
  const next = db.transaction().execute(async (following) => {
    started = true
    await insert(following, 2)
  })
  await new Promise((resolve) => setImmediate(resolve))
  expect(started).toBe(false)
  await trx.rollback().execute()
  await next
  expect(storedIDs()).toEqual([2])
})

test('a reader stops the commit of a single statement', async () => {
  const db = await open('delete')
  other.exec('begin; select * from items')
  expectBusy(await rejection(insert(db, 1)))
  other.exec('commit')
  expect(storedIDs()).toEqual([])
  await insert(db, 1)
  expect(storedIDs()).toEqual([1])
})

test('a table in use on the same connection is busy', async () => {
  other.exec('create table items (id integer primary key); insert into items values (1), (2)')
  const adapter = new NodeSQLiteAdapter({ database: file })
  const db = new Kysely<Items>({ dialect: adapter.dialect })
  opened.push(db)
  const rows = adapter.database.prepare('select id from items').iterate()
  rows.next()
  expectBusy(await rejection(sql`drop table items`.execute(db)), 6)
  rows.return?.()
  expect(storedIDs()).toEqual([1, 2])
  await sql`drop table items`.execute(db)
})

test('a stream of a locked database is busy', async () => {
  const db = await open('delete')
  other.exec('begin exclusive')
  const read = async (): Promise<void> => {
    for await (const _row of db.selectFrom('items').selectAll().stream()) break
  }
  expectBusy(await rejection(read()))
  other.exec('rollback')
})

test('changing the journal mode of a locked database is busy', async () => {
  other.exec('create table items (id integer primary key); begin immediate')
  const adapter = new NodeSQLiteAdapter({ database: file, pragmas: { busyTimeout: 20 } })
  try {
    expectBusy(await rejection(adapter.prepare()))
    other.exec('rollback')
    await adapter.prepare()
  } finally {
    await adapter.close()
  }
})

test('other SQLite errors stay unchanged', async () => {
  const db = await open()
  await insert(db, 1)
  for (const [errcode, run] of [
    [1555, () => insert(db, 1)],
    [1555, () => db.transaction().execute((trx) => insert(trx, 1))],
    [1, () => sql`select * from missing`.execute(db)],
  ] as const) {
    const error = await rejection(run())
    expect(error).toMatchObject({ code: 'ERR_SQLITE_ERROR', errcode })
    expect(AdapterErrors.hasCategory(error, 'unavailable')).toBe(false)
  }
})
