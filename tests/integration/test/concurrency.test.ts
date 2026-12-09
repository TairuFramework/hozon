import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { HozonDB, type Kysely, type StoreDefinition, sql } from '@hozon/db'
import { getLogStore, type LogStore, logStoreDefinition } from '@hozon/store-log'
import postgres from 'postgres'
import { afterEach, describe, expect, test } from 'vitest'

import { backendsNamed } from '../src/backends.js'
import { sampleLog } from '../src/helpers.js'

const WRITER = fileURLToPath(new URL('./fixtures/writer.ts', import.meta.url))

function runWriter(path: string, count: number): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ['--experimental-strip-types', '--no-warnings', WRITER, path, String(count)],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    )
    let stderr = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk
    })
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, stderr }))
  })
}

async function countLogs(store: LogStore): Promise<number> {
  let total = 0
  let cursor: string | undefined
  do {
    const page = await store.queryLogs({ limit: 1000, cursor })
    total += page.logs.length
    cursor = page.cursor
  } while (cursor !== undefined)
  return total
}

describe.each(backendsNamed('node-sqlite'))('$name', (backend) => {
  afterEach(() => backend.cleanup())

  test('two processes write the same file without SQLITE_BUSY', async () => {
    const setup = new HozonDB({ adapter: await backend.createAdapter() })
    setup.register(logStoreDefinition)
    await setup.migrate()
    await setup.close()

    const results = await Promise.all([
      runWriter(backend.location(), 500),
      runWriter(backend.location(), 500),
    ])
    expect(results).toEqual([
      { code: 0, stderr: '' },
      { code: 0, stderr: '' },
    ])

    const db = new HozonDB({ adapter: await backend.reopen() })
    db.register(logStoreDefinition)
    try {
      expect(await countLogs(await getLogStore(db))).toBe(1000)
    } finally {
      await db.close()
    }
  })
})

describe.each(backendsNamed('postgres'))('$name', (backend) => {
  afterEach(() => backend.cleanup())

  test('20 concurrent transactions with savepoints succeed', async () => {
    const db = new HozonDB({ adapter: await backend.createAdapter() })
    db.register(logStoreDefinition)
    try {
      await Promise.all(
        Array.from({ length: 20 }, (_, index) =>
          db.withTransaction(async (tx) => {
            const store = await getLogStore(tx)
            await store.addLogs([sampleLog(index, `outer ${index}`)])
            await tx.withSavepoint?.(async (savepoint) => {
              await (await getLogStore(savepoint)).addLogs([sampleLog(index, `kept ${index}`)])
            })
            await expect(
              tx.withSavepoint?.(async (savepoint) => {
                await (await getLogStore(savepoint)).addLogs([
                  sampleLog(index, `discarded ${index}`),
                ])
                throw new Error('roll back savepoint')
              }),
            ).rejects.toThrow('roll back savepoint')
          }),
        ),
      )
      const { logs } = await (await getLogStore(db)).queryLogs({ limit: 1000 })
      expect(logs).toHaveLength(40)
      expect(logs.filter((log) => log.message.startsWith('discarded'))).toEqual([])
    } finally {
      await db.close()
    }
  })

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
