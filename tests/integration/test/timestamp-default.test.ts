import { Kysely, sql } from '@hozon/db'
import { afterEach, describe, expect, test } from 'vitest'

import { backends } from '../src/backends.js'

const postgres = backends().filter((backend) => backend.name === 'postgres')

describe.each(postgres)('$name timestamp default', (backend) => {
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
