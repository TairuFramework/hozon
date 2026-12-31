import type { HozonDB } from '@hozon/db'
import { Kysely, sql } from '@hozon/db'
import { NodeSQLiteAdapter } from '@hozon/node-sqlite'
import { PostgresAdapter } from '@hozon/postgres'
import { resolveDB } from '@hozon/provider'
import { getLogStore, logStoreDefinition } from '@hozon/store-log'
import { afterEach, describe, expect, test } from 'vitest'

import { backends, backendsNamed } from '../src/backends.js'
import { type RawDB, rawStore, sampleLog } from '../src/helpers.js'

describe.each(backends())('$name', (backend) => {
  const databases: Array<HozonDB> = []

  afterEach(async () => {
    await Promise.all(databases.splice(0).map((db) => db.close()))
    await backend.cleanup()
  })

  test('resolveDB opens a working database from its path or URL', async () => {
    await (await backend.createAdapter()).close?.()
    const db = resolveDB(backend.location(), { tablePrefix: 'resolved' })
    databases.push(db)
    expect(db.adapter).toBeInstanceOf(
      backend.name === 'postgres' ? PostgresAdapter : NodeSQLiteAdapter,
    )
    db.register(logStoreDefinition)
    const store = await getLogStore(db)
    const logs = [sampleLog(1, 'resolved')]
    await store.addLogs(logs)
    expect((await store.queryLogs({ limit: 10 })).logs).toEqual(logs)
    await db.close()

    const reopened = resolveDB(backend.location(), { tablePrefix: 'resolved' })
    databases.push(reopened)
    reopened.register(logStoreDefinition)
    expect((await (await getLogStore(reopened)).queryLogs({ limit: 10 })).logs).toEqual(logs)
  })
})

describe.each(backendsNamed('postgres'))('$name int8 parsing', (backend) => {
  const databases: Array<HozonDB> = []

  afterEach(async () => {
    await Promise.all(databases.splice(0).map((db) => db.close()))
    await backend.cleanup()
  })

  const selectInt8 = async (db: HozonDB): Promise<unknown> => {
    databases.push(db)
    db.register(rawStore)
    const raw = await db.getStore<RawDB>('raw')
    const { rows } = await sql<{ value: unknown }>`SELECT 9007199254740993::int8 AS value`.execute(
      raw,
    )
    return rows[0]?.value
  }

  test('int8 columns parse to numbers by default', async () => {
    const db = resolveDB(await backend.createAdapter())
    expect(await selectInt8(db)).toBe(Number('9007199254740993'))
  })

  test('caller-provided int8 parsers take precedence', async () => {
    const adapter = await backend.createAdapter({
      postgres: {
        types: {
          int8: {
            to: 20,
            from: [20],
            serialize: (value: bigint) => value.toString(),
            parse: (value: string) => BigInt(value),
          },
        },
      },
    })
    expect(await selectInt8(resolveDB(adapter))).toBe(9007199254740993n)
  })
})

describe.each(backendsNamed('postgres'))('$name timestamp default', (backend) => {
  afterEach(() => backend.cleanup())

  test('a column default is the time of the insert, not of the table creation', async () => {
    const adapter = await backend.createAdapter()
    const db = new Kysely<Record<string, Record<string, unknown>>>({ dialect: adapter.dialect })
    await db.schema
      .createTable('events')
      .addColumn('id', 'integer', (column) => column.primaryKey())
      .addColumn('created_at', adapter.types.timestamp, (column) => {
        return column.defaultTo(adapter.functions.now).notNull()
      })
      .execute()
    await sql`SELECT pg_sleep(0.02)`.execute(db)
    const { rows } = await sql<{ before: string }>`
      SELECT clock_timestamp()::timestamptz(3)::text AS before`.execute(db)
    const before = rows[0]?.before
    await db.insertInto('events').values({ id: 1 }).execute()
    const later = await db
      .selectFrom('events')
      .select('id')
      .where('created_at', '>=', before)
      .execute()
    expect(later).toEqual([{ id: 1 }])
  })
})
