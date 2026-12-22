import { NodeSQLiteAdapter } from '@hozon/node-sqlite'
import { createQueryId, type Generated, Kysely, sql } from 'kysely'
import { afterEach, expect, test } from 'vitest'

import { TablePrefixPlugin } from '../src/table-prefix.js'

type Tables = {
  logs: { a: number; seq: Generated<number>; trace_id?: string }
  spans: { trace_id: string }
  a: { id: number }
  b: { id: number }
  items: { id: number; value: string }
  kubun_items: { id: number; value: string }
  item_view: { id: number; value: string }
  'main.logs': { seq: number }
  k_doc: { id: string; owner: string }
}

const instances: Array<Kysely<Tables>> = []
afterEach(async () => {
  await Promise.all(instances.splice(0).map((db) => db.destroy()))
})

function setup(options?: { unprefixed?: (name: string) => boolean }) {
  const adapter = new NodeSQLiteAdapter({ database: ':memory:' })
  const db = new Kysely<Tables>({
    dialect: adapter.dialect,
    plugins: [new TablePrefixPlugin('kubun', options)],
  })
  instances.push(db)
  return db
}

test('prefixes select, insert, update, delete', () => {
  const db = setup()
  expect(db.selectFrom('logs').selectAll().compile().sql).toContain('"kubun_logs"')
  expect(db.insertInto('logs').values({ a: 1 }).compile().sql).toContain('"kubun_logs"')
  expect(db.updateTable('logs').set({ a: 1 }).compile().sql).toContain('"kubun_logs"')
  expect(db.deleteFrom('logs').compile().sql).toContain('"kubun_logs"')
})

test('keeps aliases and prefixes qualified columns', () => {
  const db = setup()
  const aliased = db.selectFrom('logs as l').select('l.seq').compile().sql
  expect(aliased).toContain('"kubun_logs" as "l"')
  expect(aliased).toContain('"l"."seq"')
  expect(db.selectFrom('logs').select('logs.seq').compile().sql).toContain('"kubun_logs"."seq"')
})

test('keeps aliases that match a real table name in the current or outer query', () => {
  const db = setup()
  expect(db.selectFrom('logs as logs').select('logs.seq').compile().sql).toBe(
    'select "logs"."seq" from "kubun_logs" as "logs"',
  )
  const query = db
    .selectFrom('logs')
    .select((eb) => eb.selectFrom('a as logs').select('logs.id').as('nested'))
    .select('logs.seq')
    .compile().sql
  expect(query).toContain('(select "logs"."id" from "kubun_a" as "logs") as "nested"')
  expect(query).toContain('"kubun_logs"."seq" from "kubun_logs"')
})

test.each(['l', 'logs'] as const)('keeps lock target alias %s', (alias) => {
  const db = setup()
  expect(db.selectFrom(`logs as ${alias}`).selectAll().forUpdate(alias).compile().sql).toBe(
    `select * from "kubun_logs" as "${alias}" for update of "${alias}"`,
  )
  expect(db.selectFrom('logs').selectAll().forUpdate('logs').compile().sql).toBe(
    'select * from "kubun_logs" for update of "kubun_logs"',
  )
})

test.each(['l', 'logs'] as const)('keeps jsonAgg table alias %s', (alias) => {
  const db = setup()
  expect(
    db
      .selectFrom(`logs as ${alias}`)
      .select((eb) => eb.fn.jsonAgg(alias).as('rows'))
      .compile().sql,
  ).toBe(`select json_agg("${alias}") as "rows" from "kubun_logs" as "${alias}"`)
  expect(
    db
      .selectFrom('logs')
      .select((eb) => eb.fn.jsonAgg('logs').as('rows'))
      .compile().sql,
  ).toBe('select json_agg("kubun_logs") as "rows" from "kubun_logs"')
})

test.each(['l', 'logs'] as const)('keeps toJson table alias %s', (alias) => {
  const db = setup()
  expect(
    db
      .selectFrom(`logs as ${alias}`)
      .select((eb) => eb.fn.toJson(alias).as('row'))
      .compile().sql,
  ).toBe(`select to_json("${alias}") as "row" from "kubun_logs" as "${alias}"`)
  expect(
    db
      .selectFrom('logs')
      .select((eb) => eb.fn.toJson('logs').as('row'))
      .compile().sql,
  ).toBe('select to_json("kubun_logs") as "row" from "kubun_logs"')
})

test('prefixes raw table nodes even when their names match aliases', () => {
  const db = setup()
  expect(
    db
      .selectFrom('logs as l')
      .select(sql`to_json(${sql.table('l')})`.as('row'))
      .compile().sql,
  ).toBe('select to_json("kubun_l") as "row" from "kubun_logs" as "l"')
})

test('prefixes joins', () => {
  const query = setup().selectFrom('a').innerJoin('b', 'a.id', 'b.id').selectAll().compile().sql
  expect(query).toContain('from "kubun_a" inner join "kubun_b"')
  expect(query).toContain('"kubun_a"."id" = "kubun_b"."id"')
})

test.each(['plugged', 'unplugged'] as const)(
  'prefixes a where/in subquery from a %s builder once',
  (source) => {
    const db = setup()
    const builder = source === 'plugged' ? db : db.withoutPlugins()
    const subquery = builder.selectFrom('logs').select('logs.seq')
    expect(db.selectFrom('logs').selectAll().where('seq', 'in', subquery).compile().sql).toBe(
      'select * from "kubun_logs" where "seq" in (select "kubun_logs"."seq" from "kubun_logs")',
    )
  },
)

test.each(['plugged', 'unplugged'] as const)(
  'resolves outer references in a correlated subquery from a %s builder',
  (source) => {
    const db = setup()
    const builder = source === 'plugged' ? db : db.withoutPlugins()
    const subquery = builder
      .selectFrom('spans')
      .select('spans.trace_id')
      .where('spans.trace_id', '=', sql.ref<string>('logs.trace_id'))
    expect(
      db
        .selectFrom('logs')
        .selectAll()
        .where((eb) => eb.exists(subquery))
        .compile().sql,
    ).toBe(
      'select * from "kubun_logs" where exists (select "kubun_spans"."trace_id" from "kubun_spans" where "kubun_spans"."trace_id" = "kubun_logs"."trace_id")',
    )
  },
)

test.each(['plugged', 'unplugged'] as const)(
  'prefixes a from-subquery from a %s builder once',
  (source) => {
    const db = setup()
    const builder = source === 'plugged' ? db : db.withoutPlugins()
    const subquery = builder.selectFrom('logs').select('logs.seq').as('nested')
    expect(db.selectFrom(subquery).select('nested.seq').compile().sql).toBe(
      'select "nested"."seq" from (select "kubun_logs"."seq" from "kubun_logs") as "nested"',
    )
  },
)

test('prefixes sql.table in raw templates', () => {
  const db = setup()
  expect(sql`DROP TABLE ${sql.table('keep_log')}`.compile(db).sql).toContain('"kubun_keep_log"')
  expect(sql`CREATE TEMP TABLE ${sql.table('keep_log')} (id TEXT)`.compile(db).sql).toContain(
    '"kubun_keep_log"',
  )
})

test('prefixes schema builder tables but not index names', () => {
  const db = setup()
  expect(db.schema.createTable('logs').addColumn('a', 'integer').compile().sql).toContain(
    '"kubun_logs"',
  )
  const index = db.schema.createIndex('my_idx').on('logs').column('a').compile().sql
  expect(index).toContain('"my_idx"')
  expect(index).toContain('"kubun_logs"')
  expect(index).not.toContain('kubun_my_idx')
  expect(db.schema.dropTable('logs').compile().sql).toContain('"kubun_logs"')
})

test('leaves schema-qualified tables unchanged', () => {
  const db = setup()
  const query = db.selectFrom('main.logs').select('main.logs.seq').compile().sql
  expect(query).toContain('"main"."logs"')
  expect(query).not.toContain('kubun_')
  expect(sql`DROP TABLE ${sql.table('main.logs')}`.compile(db).sql).toBe('DROP TABLE "main"."logs"')
})

test('keeps CTE names and qualifiers while prefixing underlying tables', () => {
  const db = setup()
  const query = db
    .with('recent', (qb) => qb.selectFrom('logs').select('logs.seq'))
    .selectFrom('recent')
    .select('recent.seq')
    .compile().sql
  expect(query).toContain('with "recent" as (select "kubun_logs"."seq" from "kubun_logs")')
  expect(query).toContain('select "recent"."seq" from "recent"')
  expect(query).not.toContain('kubun_recent')
})

test('creates and queries the physical prefixed table', async () => {
  const db = setup()
  await db.schema
    .createTable('items')
    .addColumn('id', 'integer', (col) => col.primaryKey())
    .addColumn('value', 'text', (col) => col.notNull())
    .execute()
  await db.insertInto('items').values({ id: 1, value: 'stored' }).execute()
  expect(await db.selectFrom('items').selectAll().execute()).toEqual([{ id: 1, value: 'stored' }])
  const tables = await sql<{
    name: string
  }>`SELECT name FROM sqlite_master WHERE type = 'table'`.execute(db.withoutPlugins())
  expect(tables.rows).toEqual([{ name: 'kubun_items' }])
})

test('returns the query result unchanged', async () => {
  const result = { rows: [{ seq: 1 }], numAffectedRows: 1n }
  expect(
    await new TablePrefixPlugin('kubun').transformResult({ queryId: createQueryId(), result }),
  ).toBe(result)
})

test('creates an executable view from a plugged query without double prefixing', async () => {
  const db = setup()
  await db.schema
    .createTable('items')
    .addColumn('id', 'integer')
    .addColumn('value', 'text')
    .execute()
  await db.insertInto('items').values({ id: 1, value: 'view row' }).execute()
  await db.schema
    .createView('item_view')
    .as(db.selectFrom('items').selectAll().where('id', '=', 1))
    .execute()
  expect(await db.withoutPlugins().selectFrom('item_view').selectAll().execute()).toEqual([
    { id: 1, value: 'view row' },
  ])
})

test('prefixes logical names that already start with the prefix in views', async () => {
  const db = setup()
  await db.schema
    .createTable('kubun_items')
    .addColumn('id', 'integer')
    .addColumn('value', 'text')
    .execute()
  await db.insertInto('kubun_items').values({ id: 2, value: 'logical prefix' }).execute()
  await db.schema.createView('item_view').as(db.selectFrom('kubun_items').selectAll()).execute()
  expect(await db.withoutPlugins().selectFrom('item_view').selectAll().execute()).toEqual([
    { id: 2, value: 'logical prefix' },
  ])
})

test('a nonrecursive CTE reads the physical table with the same name', async () => {
  const db = setup()
  await db.schema
    .createTable('items')
    .addColumn('id', 'integer')
    .addColumn('value', 'text')
    .execute()
  await db.insertInto('items').values({ id: 1, value: 'physical row' }).execute()
  expect(
    await db
      .with('items', (qb) => qb.selectFrom('items').selectAll())
      .selectFrom('items')
      .selectAll()
      .execute(),
  ).toEqual([{ id: 1, value: 'physical row' }])
})

test('CTEs remain visible to later definitions and recursive references', async () => {
  const db = setup()
  const rows = await db
    .with('first', () => sql<{ id: number }>`(select 1 as id)`)
    .with('second', (qb) => qb.selectFrom('first').selectAll())
    .selectFrom('second')
    .selectAll()
    .execute()
  expect(rows).toEqual([{ id: 1 }])
  const recursive = await db
    .withRecursive('numbers', (qb) =>
      qb
        .selectNoFrom(sql<number>`1`.as('id'))
        .unionAll(
          qb.selectFrom('numbers').select(sql<number>`id + 1`.as('id')).where('id', '<', 3),
        ),
    )
    .selectFrom('numbers')
    .selectAll()
    .execute()
  expect(recursive).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }])
})

test('CTE names do not exempt physical write targets', async () => {
  const db = setup()
  await db.schema
    .createTable('items')
    .addColumn('id', 'integer')
    .addColumn('value', 'text')
    .execute()
  await db
    .with('items', () => sql<{ id: number; value: string }>`(select 1 as id, 'cte row' as value)`)
    .insertInto('items')
    .columns(['id', 'value'])
    .expression((eb) => eb.selectFrom('items').selectAll())
    .execute()
  expect(await db.selectFrom('items').selectAll().execute()).toEqual([{ id: 1, value: 'cte row' }])
  await db
    .with('items', () => sql<{ id: number; value: string }>`(select 2 as id, 'cte row' as value)`)
    .updateTable('items')
    .set({ value: 'updated' })
    .where('items.id', '=', 1)
    .execute()
  expect(await db.selectFrom('items').selectAll().execute()).toEqual([{ id: 1, value: 'updated' }])
  await db
    .with('items', () => sql<{ id: number }>`(select 2 as id)`)
    .deleteFrom('items')
    .where('items.id', '=', 1)
    .execute()
  expect(await db.selectFrom('items').selectAll().execute()).toEqual([])
})

test('raw SQL rewrites qualified references to explicit table parameters', async () => {
  const db = setup()
  await db.schema
    .createTable('items')
    .addColumn('id', 'integer')
    .addColumn('value', 'text')
    .execute()
  await db.insertInto('items').values({ id: 1, value: 'raw row' }).execute()
  expect(
    (
      await sql<{ id: number }>`SELECT ${sql.ref('items.id')} FROM ${sql.table('items')}`.execute(
        db,
      )
    ).rows,
  ).toEqual([{ id: 1 }])
  expect(
    (
      await sql<{
        id: number
      }>`SELECT ${sql.ref('items.id')} FROM ${sql.table('items').as('items')}`.execute(db)
    ).rows,
  ).toEqual([{ id: 1 }])
})

test('raw SQL keeps outer aliases when an aliased nested query reads a same-name table', async () => {
  const db = setup()
  await db.schema
    .createTable('items')
    .addColumn('id', 'integer')
    .addColumn('value', 'text')
    .execute()
  await db.schema.createTable('a').addColumn('id', 'integer').execute()
  await db.insertInto('items').values({ id: 2, value: 'inner' }).execute()
  await db.insertInto('a').values({ id: 1 }).execute()
  const inner = db
    .selectFrom(sql<{ id: number }>`${sql.table('items')}`.as('i'))
    .select('i.id')
    .as('inner_items')
  expect(
    (
      await sql<{
        id: number
      }>`SELECT ${sql.ref('kubun_items.id')} FROM ${sql.table('a').as('kubun_items')}, ${inner}`.execute(
        db,
      )
    ).rows,
  ).toEqual([{ id: 1 }])
})

test('correlated write qualifiers survive nested scopes while local CTE reads shadow them', async () => {
  const db = setup()
  await db.schema
    .createTable('items')
    .addColumn('id', 'integer')
    .addColumn('value', 'text')
    .execute()
  await db.schema.createTable('a').addColumn('id', 'integer').execute()
  await db.insertInto('items').values({ id: 1, value: 'original' }).execute()
  await db.insertInto('a').values({ id: 3 }).execute()
  await db
    .with('items', () => sql<{ id: number; value: string }>`(select 2 as id, 'cte row' as value)`)
    .updateTable('items')
    .set((eb) => ({
      value: eb
        .selectFrom('a')
        .select(sql<string>`cast(${sql.ref('items.id')} as text)`.as('value')),
    }))
    .execute()
  expect(await db.selectFrom('items').selectAll().execute()).toEqual([{ id: 1, value: '1' }])
  await db
    .with('items', () => sql<{ id: number; value: string }>`(select 2 as id, 'cte row' as value)`)
    .updateTable('items')
    .set((eb) => ({
      value: eb
        .selectFrom('items')
        .select(sql<string>`cast(${sql.ref('items.id')} as text)`.as('value')),
    }))
    .execute()
  expect(await db.selectFrom('items').selectAll().execute()).toEqual([{ id: 1, value: '2' }])
})

test('raw CTE definitions collect explicit tables before rewriting qualifiers', async () => {
  const db = setup()
  await db.schema
    .createTable('items')
    .addColumn('id', 'integer')
    .addColumn('value', 'text')
    .execute()
  await db.insertInto('items').values({ id: 1, value: 'raw CTE' }).execute()
  const rows = await db
    .with(
      'recent',
      () => sql<{ id: number }>`(select ${sql.ref('items.id')} from ${sql.table('items')})`,
    )
    .selectFrom('recent')
    .selectAll()
    .execute()
  expect(rows).toEqual([{ id: 1 }])
})

test('keeps tables matched by the unprefixed predicate', () => {
  const db = setup({ unprefixed: (name) => name.startsWith('k_') })
  expect(db.selectFrom('k_doc').selectAll().compile().sql).toBe('select * from "k_doc"')
  expect(db.insertInto('k_doc').values({ id: 'a', owner: 'o' }).compile().sql).toContain(
    'insert into "k_doc"',
  )
  expect(db.updateTable('k_doc').set({ owner: 'o' }).compile().sql).toContain('update "k_doc"')
  expect(db.deleteFrom('k_doc').compile().sql).toContain('delete from "k_doc"')
  expect(db.selectFrom('logs').selectAll().compile().sql).toContain('"kubun_logs"')
})

test('keeps unprefixed tables in joins, references, and subqueries', () => {
  const db = setup({ unprefixed: (name) => name.startsWith('k_') })
  expect(
    db
      .selectFrom('k_doc')
      .innerJoin('spans', 'spans.trace_id', 'k_doc.id')
      .select('k_doc.owner')
      .compile().sql,
  ).toBe(
    'select "k_doc"."owner" from "k_doc" inner join "kubun_spans" on "kubun_spans"."trace_id" = "k_doc"."id"',
  )
  expect(
    db
      .updateTable('k_doc')
      .set({ owner: 'o' })
      .where((eb) =>
        eb.exists(
          eb.selectFrom('spans').select('trace_id').whereRef('spans.trace_id', '=', 'k_doc.id'),
        ),
      )
      .compile().sql,
  ).toBe(
    'update "k_doc" set "owner" = ? where exists (select "trace_id" from "kubun_spans" where "kubun_spans"."trace_id" = "k_doc"."id")',
  )
})

test('keeps unprefixed tables in schema builders and raw sql.table', () => {
  const db = setup({ unprefixed: (name) => name.startsWith('k_') })
  expect(db.schema.createTable('k_doc').addColumn('id', 'text').compile().sql).toBe(
    'create table "k_doc" ("id" text)',
  )
  expect(db.schema.createIndex('idx_doc').on('k_doc').column('id').compile().sql).toBe(
    'create index "idx_doc" on "k_doc" ("id")',
  )
  expect(db.schema.dropTable('k_doc').compile().sql).toBe('drop table "k_doc"')
  expect(sql`select * from ${sql.table('k_doc')}`.compile(db).sql).toBe('select * from "k_doc"')
  expect(sql`select * from ${sql.table('logs')}`.compile(db).sql).toBe('select * from "kubun_logs"')
})
