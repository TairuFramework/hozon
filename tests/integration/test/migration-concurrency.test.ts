import { HozonDB, type Kysely, type StoreDefinition, sql } from '@hozon/db'
import postgres from 'postgres'
import { afterEach, describe, expect, test } from 'vitest'

import { backendsNamed } from '../src/backends.js'

describe.each(backendsNamed('postgres'))('$name', (backend) => {
  afterEach(() => backend.cleanup())

  test('failed migrations release the lock and can be retried', async () => {
    let fail = true
    const definition: StoreDefinition<unknown, unknown> = {
      name: 'tables',
      migrations: {
        '0-create': {
          async up(db) {
            await db.schema.createTable('items').addColumn('ID', 'integer').execute()
            if (fail) throw new Error('migration failed')
          },
        },
      },
      createAPI: () => ({}),
    }
    const first = new HozonDB({
      adapter: await backend.createAdapter({ postgres: { max: 1 } }),
      tablePrefix: 'first',
    })
    const second = new HozonDB({
      adapter: await backend.reopen({
        postgres: { max: 1, connection: { statement_timeout: 10000 } },
      }),
      tablePrefix: 'second',
    })
    first.register(definition)
    second.register(definition)
    try {
      await expect(first.migrate()).rejects.toThrow('migration failed')
      fail = false
      await second.migrate()
      await first.migrate()
    } finally {
      await Promise.all([first.close(), second.close()])
    }
  })

  test('distinct prefixes migrate while another prefix drops a table', async () => {
    const migrations = {
      '0-create': {
        async up(db: Kysely<unknown>) {
          await db.schema.createTable('obsolete').addColumn('ID', 'integer').execute()
        },
      },
    }
    const initial: StoreDefinition<unknown, unknown> = {
      name: 'tables',
      migrations,
      createAPI: () => ({}),
    }
    const setup = new HozonDB({ adapter: await backend.createAdapter(), tablePrefix: 'first' })
    setup.register(initial)
    await setup.migrate()
    await setup.close()
    const dropped = Promise.withResolvers<void>()
    const finish = Promise.withResolvers<void>()
    const first = new HozonDB({ adapter: await backend.reopen(), tablePrefix: 'first' })
    first.register({
      ...initial,
      migrations: {
        ...migrations,
        '1-drop': {
          async up(db) {
            await db.schema.dropTable('obsolete').execute()
            await sql`lock table pg_catalog.pg_description in access exclusive mode`.execute(db)
            dropped.resolve()
            await finish.promise
          },
        },
      },
    })
    const second = new HozonDB({
      adapter: await backend.reopen({
        postgres: {
          max: 1,
          connection: { application_name: 'hozon_migration_contender', statement_timeout: 15000 },
        },
      }),
      tablePrefix: 'second',
    })
    second.register(initial)
    const observer = postgres(backend.location(), { max: 1, onnotice: () => {} })
    const pending: Array<Promise<void>> = []
    try {
      pending.push(first.migrate())
      await Promise.race([dropped.promise, pending[0]])
      pending.push(second.migrate())
      await expect
        .poll(
          async () => {
            const rows = await observer`
          select wait_event_type from pg_stat_activity
          where application_name = 'hozon_migration_contender' and state = 'active'
        `
            return rows.some((row) => row.wait_event_type === 'Lock')
          },
          { timeout: 10000 },
        )
        .toBe(true)
      finish.resolve()
      const results = await Promise.allSettled(pending)
      for (const result of results) {
        expect(result).toEqual({ status: 'fulfilled', value: undefined })
      }
      expect(await observer`select name from first_tables_migration order by name`).toEqual([
        { name: '0-create' },
        { name: '1-drop' },
      ])
      expect(await observer`select name from second_tables_migration`).toEqual([
        { name: '0-create' },
      ])
      expect(await observer`select to_regclass('first_obsolete') as name`).toEqual([{ name: null }])
      expect(await observer`select to_regclass('second_obsolete') as name`).toEqual([
        { name: 'second_obsolete' },
      ])
      expect(
        await observer`select * from pg_locks where locktype = 'advisory' and database = (select oid from pg_database where datname = current_database())`,
      ).toEqual([])
    } finally {
      finish.resolve()
      await Promise.allSettled(pending)
      await Promise.all([first.close(), second.close(), observer.end({ timeout: 5 })])
    }
  })
})
