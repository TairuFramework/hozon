import { NodeSQLiteAdapter } from '@hozon/node-sqlite'
import { afterEach, expect, test, vi } from 'vitest'

import type { Kysely, StoreContext, StoreDefinition } from '../src/index.js'
import { HozonDB, param } from '../src/index.js'

type Tables = { items: { id: string; name: string } }
type ItemsAPI = { query: Kysely<Tables>; context: StoreContext }
type Stores = { items: ItemsAPI; other: ItemsAPI }

const instances: Array<HozonDB> = []

afterEach(async () => {
  await Promise.all(instances.splice(0).map((db) => db.close()))
})

function itemsStore(name: string, unprefixed?: boolean): StoreDefinition<Tables, ItemsAPI> {
  return {
    name,
    unprefixedTables: unprefixed ? (table) => table === 'items' : undefined,
    migrations: {
      '0-init': {
        async up(query) {
          await query.schema
            .createTable('items')
            .addColumn('id', 'text', (column) => column.primaryKey())
            .addColumn('name', 'text', (column) => column.notNull())
            .execute()
        },
      },
    },
    createAPI: (query, _adapter, context) => ({ query, context }),
  }
}

function setup(): HozonDB {
  const db = new HozonDB({ adapter: new NodeSQLiteAdapter({ database: ':memory:' }) })
  instances.push(db)
  db.register(itemsStore('items'))
  return db
}

async function seed(store: ItemsAPI, rows: Array<{ id: string; name: string }>): Promise<void> {
  await store.query.insertInto('items').values(rows).execute()
}

const selectByID = (db: Kysely<Tables>) =>
  db.selectFrom('items').select(['id', 'name']).where('id', '=', param<string>('id'))

test('prepared select matches unprepared SQL and rows', async () => {
  const db = setup()
  const store = await db.getStore<ItemsAPI>('items')
  await seed(store, [
    { id: 'a', name: 'Alpha' },
    { id: 'b', name: 'Beta' },
  ])
  const prepared = store.context.preparedQuery('byID', selectByID)
  expect(prepared.sql).toBe(selectByID(store.query).compile().sql)
  expect(prepared.sql).toContain('"hozon_items"')
  for (const id of ['a', 'b']) {
    const expected = await store.query
      .selectFrom('items')
      .select(['id', 'name'])
      .where('id', '=', id)
      .execute()
    expect(await prepared.execute(store.query, { id })).toEqual(expected)
    expect(expected).toHaveLength(1)
  }
})

test('prepared query is compiled once per key', async () => {
  const db = setup()
  const store = await db.getStore<ItemsAPI>('items')
  await seed(store, [{ id: 'a', name: 'Alpha' }])
  const build = vi.fn(selectByID)
  for (let i = 0; i < 3; i++) {
    const prepared = store.context.preparedQuery('byID', build)
    expect(await prepared.execute(store.query, { id: 'a' })).toEqual([{ id: 'a', name: 'Alpha' }])
  }
  await db.withTransaction<Stores, void>(async (tx) => {
    const txStore = await tx.getStore('items')
    for (let i = 0; i < 2; i++) {
      const prepared = txStore.context.preparedQuery('byID', build)
      expect(await prepared.execute(txStore.query, { id: 'a' })).toEqual([
        { id: 'a', name: 'Alpha' },
      ])
    }
  })
  expect(build).toHaveBeenCalledTimes(1)
})

test('default and unprefixed-table plugins keep separate entries', async () => {
  const db = setup()
  db.register(itemsStore('other', true))
  const items = await db.getStore<ItemsAPI>('items')
  const other = await db.getStore<ItemsAPI>('other')
  await seed(items, [{ id: 'a', name: 'Prefixed' }])
  await seed(other, [{ id: 'a', name: 'Unprefixed' }])

  const fromItems = items.context.preparedQuery('byID', selectByID)
  const fromOther = other.context.preparedQuery('byID', selectByID)
  expect(fromItems).not.toBe(fromOther)
  expect(fromItems.sql).toContain('"hozon_items"')
  expect(fromOther.sql).not.toContain('hozon_items')
  expect(await fromItems.execute(items.query, { id: 'a' })).toEqual([{ id: 'a', name: 'Prefixed' }])
  expect(await fromOther.execute(other.query, { id: 'a' })).toEqual([
    { id: 'a', name: 'Unprefixed' },
  ])
})

test('default-prefix stores keep separate entries for the same key', async () => {
  type NotesTables = { notes: { id: string; body: string } }
  type NotesAPI = { query: Kysely<NotesTables>; context: StoreContext }
  const db = setup()
  db.register<NotesTables, NotesAPI>({
    name: 'notes',
    migrations: {
      '0-init': {
        async up(query) {
          await query.schema
            .createTable('notes')
            .addColumn('id', 'text', (column) => column.primaryKey())
            .addColumn('body', 'text', (column) => column.notNull())
            .execute()
        },
      },
    },
    createAPI: (query, _adapter, context) => ({ query, context }),
  })
  const items = await db.getStore<ItemsAPI>('items')
  const notes = await db.getStore<NotesAPI>('notes')
  await seed(items, [{ id: 'a', name: 'Item' }])
  await notes.query.insertInto('notes').values({ id: 'a', body: 'Note' }).execute()

  const fromItems = items.context.preparedQuery('byID', selectByID)
  const fromNotes = notes.context.preparedQuery('byID', (query: Kysely<NotesTables>) =>
    query.selectFrom('notes').select(['id', 'body']).where('id', '=', param<string>('id')),
  )
  expect(await fromItems.execute(items.query, { id: 'a' })).toEqual([{ id: 'a', name: 'Item' }])
  expect(await fromNotes.execute(notes.query, { id: 'a' })).toEqual([{ id: 'a', body: 'Note' }])
})

test('transaction sees its own uncommitted rows through a prepared query', async () => {
  const db = setup()
  const store = await db.getStore<ItemsAPI>('items')
  const rootPrepared = store.context.preparedQuery('byID', selectByID)
  const rollback = new Error('rollback')
  const insertInTransaction = (fail: boolean) =>
    db.withTransaction<Stores, void>(async (tx) => {
      const txStore = await tx.getStore('items')
      await seed(txStore, [{ id: 'a', name: 'Alpha' }])
      const txPrepared = txStore.context.preparedQuery('byID', selectByID)
      expect(await txPrepared.execute(txStore.query, { id: 'a' })).toEqual([
        { id: 'a', name: 'Alpha' },
      ])
      if (fail) throw rollback
    })
  await expect(insertInTransaction(true)).rejects.toBe(rollback)
  expect(await rootPrepared.execute(store.query, { id: 'a' })).toEqual([])
  await insertInTransaction(false)
  expect(await rootPrepared.execute(store.query, { id: 'a' })).toEqual([{ id: 'a', name: 'Alpha' }])
})

test('literal value in a prepared query throws', async () => {
  const db = setup()
  const store = await db.getStore<ItemsAPI>('items')
  expect(() =>
    store.context.preparedQuery('literal', (query: Kysely<Tables>) =>
      query.selectFrom('items').select('id').where('id', '=', 'x'),
    ),
  ).toThrow(/literal/)
  expect(() =>
    store.context.preparedQuery('limit', (query: Kysely<Tables>) =>
      query.selectFrom('items').select('id').where('id', '=', param<string>('id')).limit(1),
    ),
  ).toThrow(/literal/)
})

test('missing value throws', async () => {
  const db = setup()
  const store = await db.getStore<ItemsAPI>('items')
  const prepared = store.context.preparedQuery('byID', selectByID)
  await expect(prepared.execute(store.query, {})).rejects.toThrow(/"id"/)
})

test('same name at two positions binds the same value', async () => {
  const db = setup()
  const store = await db.getStore<ItemsAPI>('items')
  await seed(store, [
    { id: 'a', name: 'a' },
    { id: 'b', name: 'other' },
  ])
  const prepared = store.context.preparedQuery('idIsName', (query: Kysely<Tables>) =>
    query
      .selectFrom('items')
      .select('id')
      .where('id', '=', param<string>('value'))
      .where('name', '=', param<string>('value')),
  )
  expect(await prepared.execute(store.query, { value: 'a' })).toEqual([{ id: 'a' }])
  expect(await prepared.execute(store.query, { value: 'b' })).toEqual([])
})
