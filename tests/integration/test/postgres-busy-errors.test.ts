import { AdapterErrors } from '@hozon/adapter'
import { Kysely, sql } from '@hozon/db'
import { PostgresAdapter } from '@hozon/postgres'
import postgres from 'postgres'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, test } from 'vitest'

type Items = { busy_items: { id: number; value: number } }

const postgresURL = inject('postgresURL')

async function rejection(run: Promise<unknown>): Promise<unknown> {
  return await run.then(
    () => expect.fail('Expected a rejection'),
    (error: unknown) => error,
  )
}

function expectTemporary(error: unknown, reason: string, sqlState: string): void {
  expect(error).toMatchObject({ code: 'HZ08', data: { reason }, cause: { code: sqlState } })
}

function expectPlain(error: unknown, sqlState: string): void {
  expect(error).toBeInstanceOf(postgres.PostgresError)
  expect(error).toMatchObject({ code: sqlState })
  expect(AdapterErrors.hasCategory(error, 'unavailable', 'outcomeUnknown')).toBe(false)
}

describe.skipIf(postgresURL == null)('postgres busy errors', () => {
  let admin: postgres.Sql
  let db: Kysely<Items>

  const values = async (): Promise<Array<number>> => {
    const rows = await admin<Array<{ value: number }>>`select value from busy_items order by id`
    return rows.map((row) => row.value)
  }
  const update = (source: Kysely<Items>, id: number, value: number): Promise<unknown> => {
    return source.updateTable('busy_items').set({ value }).where('id', '=', id).execute()
  }

  beforeAll(() => {
    admin = postgres(postgresURL ?? '', { max: 2, onnotice: () => {} })
  })

  beforeEach(async () => {
    await admin`drop table if exists busy_items`
    await admin`create table busy_items (id integer primary key, value integer not null)`
    await admin`insert into busy_items values (1, 0), (2, 0)`
    const adapter = new PostgresAdapter({
      url: postgresURL ?? '',
      options: { max: 4, onnotice: () => {} },
    })
    db = new Kysely<Items>({ dialect: adapter.dialect })
  })

  afterEach(async () => {
    await db.destroy()
  })

  afterAll(async () => {
    await admin`drop table if exists busy_items`
    await admin.end({ timeout: 5 })
  })

  test('a deadlock undoes the transaction that loses', async () => {
    const locked = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]
    const write = (own: number): Promise<number> => {
      return db.transaction().execute(async (trx) => {
        await update(trx, own, own)
        locked[own - 1]?.resolve()
        await Promise.all(locked.map(({ promise }) => promise))
        await update(trx, 3 - own, own)
        return own
      })
    }
    const results = await Promise.allSettled([write(1), write(2)])
    const stored = results.flatMap((result) => {
      return result.status === 'fulfilled' ? [result.value] : []
    })
    const failed = results.flatMap((result) => {
      return result.status === 'rejected' ? [result.reason] : []
    })
    expect(failed).toHaveLength(1)
    expectTemporary(failed[0], 'TRANSACTION_CONFLICT', '40P01')
    expect(await values()).toEqual([stored[0], stored[0]])
  })

  test('a serialization failure in a statement undoes the transaction', async () => {
    const attempt = (compete: boolean): Promise<unknown> => {
      return db
        .transaction()
        .setIsolationLevel('repeatable read')
        .execute(async (trx) => {
          await update(trx, 1, 1)
          if (compete) await admin`update busy_items set value = 5 where id = 2`
          await update(trx, 2, 1)
        })
    }
    expectTemporary(await rejection(attempt(true)), 'TRANSACTION_CONFLICT', '40001')
    expect(await values()).toEqual([0, 5])
    await attempt(false)
    expect(await values()).toEqual([1, 1])
  })

  test('a serialization failure at COMMIT undoes the transaction', async () => {
    const [first, second] = await Promise.all(
      [1, 2].map(async (id) => {
        const trx = await db.startTransaction().setIsolationLevel('serializable').execute()
        await trx.selectFrom('busy_items').select('value').execute()
        await update(trx, id, id)
        return trx
      }),
    )
    await first?.commit().execute()
    const error = await rejection(second?.commit().execute() ?? Promise.resolve())
    await second?.rollback().execute()
    expectTemporary(error, 'TRANSACTION_CONFLICT', '40001')
    expect(await values()).toEqual([1, 0])
  })

  test('a lock that is not available leaves the statement without effect', async () => {
    const lock = await admin.reserve()
    try {
      await lock`begin`
      await lock`select 1 from busy_items where id = 2 for update`
      const read = db.selectFrom('busy_items').selectAll().where('id', '=', 2).forUpdate().noWait()
      expectTemporary(await rejection(read.execute()), 'DATABASE_BUSY', '55P03')
      const delivered: Array<number> = []
      const stream = async (): Promise<void> => {
        const rows = db
          .selectFrom('busy_items')
          .select('id')
          .orderBy('id')
          .forUpdate()
          .noWait()
          .stream(1)
        for await (const row of rows) delivered.push(row.id)
      }
      expectTemporary(await rejection(stream()), 'DATABASE_BUSY', '55P03')
      expect(delivered).toEqual([1])
      const raw = sql.raw(`update busy_items set value = 7 where id = 1;
        select value, case when value > 0 then 'commit' end from busy_items for update nowait`)
      expectTemporary(await rejection(raw.execute(db)), 'DATABASE_BUSY', '55P03')
      expectTemporary(
        await rejection(db.transaction().execute((trx) => raw.execute(trx))),
        'DATABASE_BUSY',
        '55P03',
      )
      await db.transaction().execute(async (trx) => {
        await sql`set local lock_timeout = '20ms'`.execute(trx)
        await update(trx, 1, 1)
        await sql`savepoint attempt`.execute(trx)
        expectTemporary(await rejection(update(trx, 2, 1)), 'DATABASE_BUSY', '55P03')
        await sql`rollback to attempt`.execute(trx)
      })
    } finally {
      await lock`rollback`
      lock.release()
    }
    expect(await values()).toEqual([1, 0])
  })

  describe('after work that is already stored', () => {
    const blocked = 'select * from busy_items where id = 2 for update nowait'
    let lock: postgres.ReservedSql

    beforeEach(async () => {
      lock = await admin.reserve()
      await lock`begin`
      await lock`select 1 from busy_items where id = 2 for update`
    })

    afterEach(async () => {
      await lock`rollback`
      lock.release()
    })

    test.each(['commit', 'COMMIT WORK', 'end'])(
      'a batch that contains %s keeps the database error',
      async (control) => {
        const batch = sql.raw(
          `update busy_items set value = value + 1 where id = 1; ${control}; ${blocked}`,
        )
        expectPlain(await rejection(batch.execute(db)), '55P03')
        expect(await values()).toEqual([1, 0])
        const transaction = db.transaction().execute((trx) => batch.execute(trx))
        expectPlain(await rejection(transaction), '55P03')
        expect(await values()).toEqual([2, 0])
      },
    )

    test.each([
      { controls: ['commit'], stored: 1 },
      { controls: ['commit and chain'], stored: 1 },
      { controls: ['commit', 'begin'], stored: 1 },
      { controls: ['rollback'], stored: 0 },
    ])('a statement after raw $controls keeps the database error', async ({ controls, stored }) => {
      await db.connection().execute(async (connection) => {
        const attempt = connection.transaction().execute(async (trx) => {
          await update(trx, 1, 1)
          for (const control of controls) await sql.raw(control).execute(trx)
          await sql.raw(blocked).execute(trx)
        })
        expectPlain(await rejection(attempt), '55P03')
        expect(await values()).toEqual([stored, 0])
        expectTemporary(
          await rejection(sql.raw(blocked).execute(connection)),
          'DATABASE_BUSY',
          '55P03',
        )
        const next = connection.transaction().execute((trx) => sql.raw(blocked).execute(trx))
        expectTemporary(await rejection(next), 'DATABASE_BUSY', '55P03')
      })
    })

    test('a COMMIT answered with ROLLBACK ends the transaction for the connection', async () => {
      await db.connection().execute(async (connection) => {
        const attempt = connection.transaction().execute(async (trx) => {
          await rejection(sql.raw(blocked).execute(trx))
        })
        expect(await rejection(attempt)).toHaveProperty('name', 'AbortedTransactionError')
        expectTemporary(
          await rejection(sql.raw(blocked).execute(connection)),
          'DATABASE_BUSY',
          '55P03',
        )
      })
    })

    test.each([
      'rollback to savepoint attempt',
      'ROLLBACK WORK TO SAVEPOINT attempt',
      'rollback transaction to attempt',
    ])('%s keeps the transaction', async (control) => {
      const attempt = db.transaction().execute(async (trx) => {
        await sql`savepoint attempt`.execute(trx)
        await sql.raw(control).execute(trx)
        await sql.raw(blocked).execute(trx)
      })
      expectTemporary(await rejection(attempt), 'DATABASE_BUSY', '55P03')
    })

    test('a procedure that commits keeps the database error', async () => {
      await admin.unsafe(`create or replace procedure busy_procedure() language plpgsql as $$ begin
        update busy_items set value = 3 where id = 1;
        commit;
        perform 1 from busy_items where id = 2 for update nowait;
      end $$`)
      try {
        expectPlain(await rejection(sql`call busy_procedure()`.execute(db)), '55P03')
        expect(await values()).toEqual([3, 0])
      } finally {
        await admin`drop procedure busy_procedure()`
      }
    })
  })

  test('a failing COMMIT after an earlier raw COMMIT keeps the database error', async () => {
    const other = await db.startTransaction().setIsolationLevel('serializable').execute()
    const error = await rejection(
      db
        .transaction()
        .setIsolationLevel('serializable')
        .execute(async (trx) => {
          await update(trx, 1, 1)
          await sql`commit and chain`.execute(trx)
          await trx.selectFrom('busy_items').select('value').execute()
          await other.selectFrom('busy_items').select('value').execute()
          await update(other, 2, 5)
          await update(trx, 1, 2)
          await other.commit().execute()
        }),
    )
    expectPlain(error, '40001')
    expect(await values()).toEqual([1, 5])
  })
})
