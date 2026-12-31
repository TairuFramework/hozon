import type { Migration, MigrationContext } from '@hozon/db'
import { compareText } from '@hozon/db'

export function blobStoreMigrations(ctx: MigrationContext): Record<string, Migration> {
  return {
    '0-init': {
      async up(db) {
        await db.schema
          .createTable('blob_entries')
          .addColumn('blob_id', ctx.types.text, (column) => column.notNull().primaryKey())
          .addColumn('content_length', ctx.types.bigint, (column) => column.notNull())
          .addColumn('encrypted', 'integer', (column) => column.notNull().defaultTo(0))
          .addColumn('key_id', ctx.types.text)
          .addColumn('chunk_size', 'integer', (column) => column.notNull())
          .addColumn('state', ctx.types.text, (column) => column.notNull())
          .addColumn('pinned', 'integer', (column) => column.notNull().defaultTo(0))
          .addColumn('created_at', ctx.types.bigint, (column) => column.notNull())
          .addColumn('content_type', ctx.types.text)
          .execute()
        await db.schema
          .createTable('blob_chunks')
          .addColumn('blob_id', ctx.types.text, (column) => column.notNull())
          .addColumn('index', 'integer', (column) => column.notNull())
          .addColumn('digest', ctx.types.binary, (column) => column.notNull())
          .addPrimaryKeyConstraint(`${ctx.tablePrefix}_blob_chunks_pkey`, ['blob_id', 'index'])
          .addForeignKeyConstraint(
            `${ctx.tablePrefix}_blob_chunks_entry_fkey`,
            ['blob_id'],
            'blob_entries',
            ['blob_id'],
            (constraint) => constraint.onDelete('cascade'),
          )
          .execute()
        await db.schema
          .createTable('blob_byte_deletions')
          .addColumn('blob_id', ctx.types.text, (column) => column.notNull())
          .addColumn('queued_at', ctx.types.bigint, (column) => column.notNull())
          .addPrimaryKeyConstraint(`${ctx.tablePrefix}_blob_byte_deletions_pkey`, ['blob_id'])
          .execute()
        await db.schema
          .createIndex(`${ctx.tablePrefix}_blob_byte_deletions_at_idx`)
          .on('blob_byte_deletions')
          .column('queued_at')
          .execute()
        await db.schema
          .createTable('blob_refs')
          .addColumn('blob_id', ctx.types.text, (column) => column.notNull())
          .addColumn('kind', ctx.types.text, (column) => compareText(ctx)(column.notNull()))
          .addColumn('key', ctx.types.text, (column) => compareText(ctx)(column.notNull()))
          .addColumn('created_at', ctx.types.bigint, (column) => column.notNull())
          .addPrimaryKeyConstraint(`${ctx.tablePrefix}_blob_refs_pkey`, ['blob_id', 'kind', 'key'])
          .execute()
        await db.schema
          .createIndex(`${ctx.tablePrefix}_blob_refs_holder_idx`)
          .on('blob_refs')
          .columns(['kind', 'key', 'blob_id'])
          .execute()
        await db.schema
          .createTable('blob_releases')
          .addColumn('blob_id', ctx.types.text, (column) => column.notNull())
          .addColumn('released_at', ctx.types.bigint, (column) => column.notNull())
          .addPrimaryKeyConstraint(`${ctx.tablePrefix}_blob_releases_pkey`, ['blob_id'])
          .addForeignKeyConstraint(
            `${ctx.tablePrefix}_blob_releases_entry_fkey`,
            ['blob_id'],
            'blob_entries',
            ['blob_id'],
            (constraint) => constraint.onDelete('cascade'),
          )
          .execute()
        await db.schema
          .createIndex(`${ctx.tablePrefix}_blob_releases_at_idx`)
          .on('blob_releases')
          .column('released_at')
          .execute()
        await db.schema
          .createTable('blob_fetch_sessions')
          .addColumn('blob_id', ctx.types.text, (column) => column.notNull())
          .addColumn('owner', ctx.types.text, (column) => compareText(ctx)(column.notNull()))
          .addColumn('staging_id', ctx.types.text, (column) => column.notNull().unique())
          .addColumn('content_length', ctx.types.bigint, (column) => column.notNull())
          .addColumn('chunk_size', 'integer', (column) => column.notNull())
          .addColumn('content_type', ctx.types.text)
          .addColumn('encrypted', 'integer', (column) => column.notNull().defaultTo(0))
          .addColumn('key_id', ctx.types.text)
          .addColumn('created_at', ctx.types.bigint, (column) => column.notNull())
          .addColumn('updated_at', ctx.types.bigint, (column) => column.notNull())
          .addPrimaryKeyConstraint(`${ctx.tablePrefix}_blob_fetch_sessions_pkey`, [
            'blob_id',
            'owner',
          ])
          .addForeignKeyConstraint(
            `${ctx.tablePrefix}_blob_fetch_sessions_entry_fkey`,
            ['blob_id'],
            'blob_entries',
            ['blob_id'],
            (constraint) => constraint.onDelete('cascade'),
          )
          .execute()
        await db.schema
          .createIndex(`${ctx.tablePrefix}_blob_fetch_sessions_owner_idx`)
          .on('blob_fetch_sessions')
          .columns(['owner', 'blob_id'])
          .execute()
        await db.schema
          .createTable('blob_fetch_chunks')
          .addColumn('staging_id', ctx.types.text, (column) => column.notNull())
          .addColumn('index', 'integer', (column) => column.notNull())
          .addColumn('digest', ctx.types.binary, (column) => column.notNull())
          .addColumn('present', 'integer', (column) => column.notNull().defaultTo(0))
          .addPrimaryKeyConstraint(`${ctx.tablePrefix}_blob_fetch_chunks_pkey`, [
            'staging_id',
            'index',
          ])
          .addForeignKeyConstraint(
            `${ctx.tablePrefix}_blob_fetch_chunks_session_fkey`,
            ['staging_id'],
            'blob_fetch_sessions',
            ['staging_id'],
            (constraint) => constraint.onDelete('cascade'),
          )
          .execute()
      },
      async down(db) {
        await db.schema.dropTable('blob_fetch_chunks').execute()
        await db.schema.dropTable('blob_fetch_sessions').execute()
        await db.schema.dropTable('blob_releases').execute()
        await db.schema.dropTable('blob_refs').execute()
        await db.schema.dropTable('blob_byte_deletions').execute()
        await db.schema.dropTable('blob_chunks').execute()
        await db.schema.dropTable('blob_entries').execute()
      },
    },
  }
}
