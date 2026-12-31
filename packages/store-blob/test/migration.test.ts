import { HozonDB, SchemaVersionError } from '@hozon/db'
import { NodeSQLiteAdapter } from '@hozon/node-sqlite'
import type { Kysely } from 'kysely'
import { expect, test } from 'vitest'

import { blobStoreDefinition } from '../src/definition.js'
import { getBlobStore } from '../src/index.js'
import { blobStoreMigrations } from '../src/migrations.js'

type Tables = Record<string, Record<string, unknown>>

test('the migration creates every table of the store and removes them again', async () => {
  const adapter = new NodeSQLiteAdapter({ database: ':memory:' })
  const db = new HozonDB({ adapter })
  db.register<Tables, Kysely<Tables>>({ name: 'raw', migrations: {}, createAPI: (query) => query })
  try {
    const raw = await db.getStore<Kysely<Tables>>('raw')
    const names = async () => (await raw.introspection.getTables()).map((table) => table.name)
    const before = await names()
    const migration = blobStoreMigrations({
      tablePrefix: 'hozon',
      kind: adapter.kind,
      types: adapter.types,
      functions: adapter.functions,
    })['0-init']
    if (migration?.down === undefined) throw new Error('Missing migration')
    await migration.up(raw)
    expect((await names()).filter((name) => !before.includes(name)).sort()).toEqual([
      'hozon_blob_byte_deletions',
      'hozon_blob_chunks',
      'hozon_blob_entries',
      'hozon_blob_fetch_chunks',
      'hozon_blob_fetch_sessions',
      'hozon_blob_refs',
      'hozon_blob_releases',
    ])
    await migration.down(raw)
    expect(await names()).toEqual(before)
  } finally {
    await db.close()
  }
})

test('a database with the former separate migrations is refused', async () => {
  const adapter = new NodeSQLiteAdapter({ database: ':memory:' })
  const db = new HozonDB({ adapter })
  db.register(blobStoreDefinition)
  try {
    adapter.database.exec(
      `CREATE TABLE hozon_blob_migration (name text PRIMARY KEY, timestamp text NOT NULL);
       INSERT INTO hozon_blob_migration VALUES ('0-init', '2026-01-01'), ('1-sessions', '2026-01-02')`,
    )
    await expect(getBlobStore(db)).rejects.toBeInstanceOf(SchemaVersionError)
  } finally {
    await db.close()
  }
})
