import { AdapterErrors } from '@hozon/adapter'
import { Kysely, sql } from '@hozon/db'
import { PostgresAdapter, type PostgresAdapterParams } from '@hozon/postgres'
import postgres from 'postgres'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, test } from 'vitest'

import { type PostgresProxy, startPostgresProxy } from '../src/postgres-proxy.js'

type Db = { connection_items: { id: number } }

const postgresURL = inject('postgresURL')

async function rejection(run: Promise<unknown>): Promise<unknown> {
  return await run.then(
    () => expect.fail('Expected a rejection'),
    (error: unknown) => error,
  )
}

function expectCoded(error: unknown, reason: string, code: string): void {
  expect(error).toMatchObject({ code, data: { reason }, cause: { code: expect.any(String) } })
}

describe.skipIf(postgresURL == null)('postgres connection errors', () => {
  const url = postgresURL ?? ''
  const opened: Array<Kysely<Db>> = []
  let admin: postgres.Sql
  let proxy: PostgresProxy

  function open(target: string, options: PostgresAdapterParams['options'] = {}): Kysely<Db> {
    const adapter = new PostgresAdapter({
      url: target,
      options: { max: 1, onnotice: () => {}, ...options },
    })
    const db = new Kysely<Db>({ dialect: adapter.dialect })
    opened.push(db)
    return db
  }

  async function storedIDs(): Promise<Array<number>> {
    const rows = await admin<Array<{ id: number }>>`select id from connection_items order by id`
    return rows.map((row) => row.id)
  }

  async function backendPID(db: Kysely<Db>): Promise<number> {
    const { rows } = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(db)
    return rows[0]?.pid ?? expect.fail('Expected a backend PID')
  }

  async function terminate(pid: number): Promise<void> {
    const [row] = await admin`select pg_terminate_backend(${pid}, 10000) as terminated`
    expect(row?.terminated).toBe(true)
  }

  async function waitForLock(pid: number): Promise<void> {
    await expect
      .poll(
        async () => {
          const rows = await admin`select 1 from pg_locks where pid = ${pid} and not granted`
          return rows.length
        },
        { timeout: 10_000, interval: 5 },
      )
      .toBe(1)
  }

  beforeAll(async () => {
    admin = postgres(url, { max: 2, onnotice: () => {} })
    proxy = await startPostgresProxy(url)
  })

  beforeEach(async () => {
    await admin`drop table if exists connection_items`
    await admin`create table connection_items (id integer primary key)`
  })

  afterEach(async () => {
    await Promise.all(opened.splice(0).map((db) => db.destroy()))
  })

  afterAll(async () => {
    await admin`drop table if exists connection_items`
    await admin.end({ timeout: 5 })
    await proxy.stop()
  })

  test('a backend terminated during a statement leaves the outcome unknown', async () => {
    const db = open(url)
    const lock = await admin.reserve()
    try {
      await lock`begin`
      await lock`lock table connection_items in access exclusive mode`
      const pid = await backendPID(db)
      const failed = rejection(db.insertInto('connection_items').values({ id: 1 }).execute())
      await waitForLock(pid)
      await terminate(pid)
      const error = await failed
      expectCoded(error, 'CONNECTION_LOST', 'HZ09')
      expect(error).toMatchObject({ cause: { code: '57P01' } })
    } finally {
      await lock`rollback`
      lock.release()
    }
    await db.insertInto('connection_items').values({ id: 2 }).execute()
    expect(await storedIDs()).toEqual([2])
  })

  test('a backend terminated between statements undoes the transaction', async () => {
    const db = open(url)
    const attempt = (interrupt: boolean): Promise<void> => {
      return db.transaction().execute(async (trx) => {
        await trx.insertInto('connection_items').values({ id: 1 }).execute()
        if (interrupt) await terminate(await backendPID(trx))
        await trx.insertInto('connection_items').values({ id: 2 }).execute()
      })
    }
    expectCoded(await rejection(attempt(true)), 'TRANSACTION_LOST', 'HZ08')
    expect(await storedIDs()).toEqual([])
    await attempt(false)
    expect(await storedIDs()).toEqual([1, 2])
  })

  test('a transaction that ignores a lost connection cannot report a commit', async () => {
    const db = open(url)
    const error = await rejection(
      db.transaction().execute(async (trx) => {
        await trx.insertInto('connection_items').values({ id: 1 }).execute()
        await terminate(await backendPID(trx))
        await rejection(trx.insertInto('connection_items').values({ id: 2 }).execute())
      }),
    )
    expectCoded(error, 'TRANSACTION_LOST', 'HZ08')
    expect(await storedIDs()).toEqual([])
  })

  test.each([
    { when: 'after-reply', stored: [1] },
    { when: 'before-server', stored: [] },
  ] as const)('a COMMIT cut $when leaves the outcome unknown', async ({ when, stored }) => {
    const db = open(proxy.url)
    const error = await rejection(
      db.transaction().execute(async (trx) => {
        await trx.insertInto('connection_items').values({ id: 1 }).execute()
        proxy.cut({ statement: 'commit', when })
      }),
    )
    expectCoded(error, 'CONNECTION_LOST', 'HZ09')
    expect(await storedIDs()).toEqual(stored)
  })

  test('a controlled transaction keeps the unknown outcome when it rolls back', async () => {
    const db = open(proxy.url)
    const trx = await db.startTransaction().execute()
    await trx.insertInto('connection_items').values({ id: 1 }).execute()
    proxy.cut({ statement: 'commit', when: 'after-reply' })
    const error = await rejection(trx.commit().execute())
    expectCoded(error, 'CONNECTION_LOST', 'HZ09')
    expect(await rejection(trx.rollback().execute())).toBe(error)
    expect(await storedIDs()).toEqual([1])
  })

  test.each(['begin', 'insert into', 'savepoint', 'rollback'])(
    'a transaction cut at %s before its commit did not run',
    async (statement) => {
      const db = open(proxy.url)
      await sql`select 1`.execute(db)
      proxy.cut({ statement, when: 'after-reply' })
      const error = await rejection(
        db.transaction().execute(async (trx) => {
          await trx.insertInto('connection_items').values({ id: 1 }).execute()
          await sql`savepoint nested`.execute(trx)
          throw new Error('undo')
        }),
      )
      expectCoded(error, 'TRANSACTION_LOST', 'HZ08')
      expect(await storedIDs()).toEqual([])
    },
  )

  test.each([
    'commit',
    'insert into connection_items values (2); commit',
    'COMMIT AND CHAIN',
    'rollback; insert into connection_items values (1)',
  ])('raw transaction control leaves the outcome unknown (%s)', async (statement) => {
    const db = open(proxy.url)
    const error = await rejection(
      db.transaction().execute(async (trx) => {
        await trx.insertInto('connection_items').values({ id: 1 }).execute()
        proxy.cut({ statement, when: 'after-reply' })
        await sql.raw(statement).execute(trx)
      }),
    )
    expectCoded(error, 'CONNECTION_LOST', 'HZ09')
    expect(await storedIDs()).toContain(1)
  })

  test.each(['commit', 'rollback'])(
    'statements after a raw %s run outside the transaction',
    async (statement) => {
      const db = open(proxy.url)
      const error = await rejection(
        db.transaction().execute(async (trx) => {
          await sql.raw(statement).execute(trx)
          proxy.cut({ statement: 'insert into', when: 'after-reply' })
          await trx.insertInto('connection_items').values({ id: 1 }).execute()
        }),
      )
      expectCoded(error, 'CONNECTION_LOST', 'HZ09')
      expect(await storedIDs()).toEqual([1])
    },
  )

  test('a statement on a connection already known to be lost did not run', async () => {
    const db = open(proxy.url)
    await db.connection().execute(async (connection) => {
      proxy.cut({ statement: 'insert into', when: 'after-reply' })
      const insert = (id: number): Promise<unknown> => {
        return connection.insertInto('connection_items').values({ id }).execute()
      }
      expectCoded(await rejection(insert(1)), 'CONNECTION_LOST', 'HZ09')
      expectCoded(await rejection(insert(2)), 'CONNECTION_FAILED', 'HZ08')
    })
    expect(await storedIDs()).toEqual([1])
  })

  test('a lost stream reports the same codes as a statement', async () => {
    await admin`insert into connection_items select generate_series(1, 10)`
    const db = open(url)
    const read = async (source: Kysely<Db>): Promise<Array<number>> => {
      const seen: Array<number> = []
      for await (const row of source.selectFrom('connection_items').select('id').stream(2)) {
        seen.push(row.id)
        if (seen.length === 1) {
          const [backend] = await admin<Array<{ pid: number }>>`
            select pid from pg_stat_activity
            where query like 'select "id" from "connection_items"%' and pid <> pg_backend_pid()
              and state <> 'idle'`
          await terminate(backend?.pid ?? expect.fail('Expected a streaming backend'))
        }
      }
      return seen
    }
    expectCoded(await rejection(read(db)), 'CONNECTION_LOST', 'HZ09')
    expectCoded(
      await rejection(db.transaction().execute((trx) => read(trx))),
      'TRANSACTION_LOST',
      'HZ08',
    )
  })

  test('a stream that the caller stops releases its connection', async () => {
    await admin`insert into connection_items select generate_series(1, 10)`
    const db = open(url)
    for await (const _row of db.selectFrom('connection_items').select('id').stream(2)) break
    expect(await db.selectFrom('connection_items').select('id').execute()).toHaveLength(10)
  })

  test.each(['cancel query', 'kill session'] as const)(
    'an aborted statement can still %s',
    async (inflightQueryAbortStrategy) => {
      const db = open(url, { max: 2 })
      const lock = await admin.reserve()
      try {
        await lock`begin`
        await lock`lock table connection_items in access exclusive mode`
        const controller = new AbortController()
        const failed = rejection(
          db
            .insertInto('connection_items')
            .values({ id: 1 })
            .execute({ signal: controller.signal, inflightQueryAbortStrategy }),
        )
        await expect
          .poll(
            async () => {
              const rows = await admin`select 1 from pg_locks
              where relation = 'connection_items'::regclass and not granted`
              return rows.length
            },
            { timeout: 10_000, interval: 5 },
          )
          .toBe(1)
        const reason = new Error('stopped by the caller')
        controller.abort(reason)
        expect(await failed).toBe(reason)
      } finally {
        await lock`rollback`
        lock.release()
      }
      await db.insertInto('connection_items').values({ id: 2 }).execute()
      expect(await storedIDs()).toEqual([2])
    },
  )

  test('a query timeout that drops the connection leaves the outcome unknown', async () => {
    const db = open(proxy.url, { query_timeout: 0.1, cancel_timeout: 0.1 })
    await sql`select 1`.execute(db)
    proxy.cut({ statement: 'insert into', when: 'never-reply' })
    const error = await rejection(db.insertInto('connection_items').values({ id: 1 }).execute())
    expectCoded(error, 'CONNECTION_LOST', 'HZ09')
    expect(error).toMatchObject({ cause: { code: 'QUERY_TIMEOUT' } })
  })

  test('a server that accepts no more connections did not run the statement', async () => {
    const role = 'hozon_no_connections'
    await admin.unsafe(`drop role if exists ${role}`)
    await admin.unsafe(`create role ${role} login password 'limited' connection limit 0`)
    const target = new URL(url)
    target.username = role
    target.password = 'limited'
    try {
      const db = open(target.toString(), { connect_timeout: 0.1, backoff: 0.01 })
      const error = await rejection(sql`select 1`.execute(db))
      expectCoded(error, 'CONNECTION_FAILED', 'HZ08')
      expect(error).toMatchObject({ cause: { code: '53300' } })
    } finally {
      await admin.unsafe(`drop role ${role}`)
    }
  })

  test('a missing database stays a plain database error', async () => {
    const target = new URL(url)
    target.pathname = '/hozon_missing_database'
    const error = await rejection(sql`select 1`.execute(open(target.toString())))
    expect(error).toBeInstanceOf(postgres.PostgresError)
    expect(error).toMatchObject({ code: '3D000' })
  })

  test('ordinary database errors stay unchanged', async () => {
    const db = open(url)
    const raise = (code: string) => {
      return sql.raw(
        `do $$ begin raise exception using errcode = '${code}', message = 'probe'; end $$`,
      )
    }
    await db.insertInto('connection_items').values({ id: 1 }).execute()
    const duplicate = db.insertInto('connection_items').values({ id: 1 })
    const cases: Array<[string, (source: Kysely<Db>) => Promise<unknown>]> = [
      ['23505', (source) => source.executeQuery(duplicate)],
      ['42601', (source) => sql`selec 1`.execute(source)],
      ...['40001', '40P01', '55P03', '08006', '57P01'].map(
        (code): [string, (source: Kysely<Db>) => Promise<unknown>] => [
          code,
          (source) => raise(code).execute(source),
        ],
      ),
    ]
    for (const [code, run] of cases) {
      for (const error of [
        await rejection(run(db)),
        await rejection(db.transaction().execute((trx) => run(trx))),
      ]) {
        expect(error).toBeInstanceOf(postgres.PostgresError)
        expect(error).toMatchObject({ code })
        expect(AdapterErrors.hasCategory(error, 'unavailable', 'outcomeUnknown')).toBe(false)
      }
    }
  })

  test('a deferred constraint that fails at COMMIT stays unchanged', async () => {
    await admin`alter table connection_items add parent integer
      references connection_items (id) deferrable initially deferred`
    const error = await rejection(
      open(url)
        .transaction()
        .execute(async (trx) => {
          await sql`insert into connection_items (id, parent) values (1, 9)`.execute(trx)
        }),
    )
    expect(error).toBeInstanceOf(postgres.PostgresError)
    expect(error).toMatchObject({ code: '23503' })
  })
})
