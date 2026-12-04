import { AbstractSQLiteAdapter, type WritePriority } from '@hozon/adapter'
import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite'
import type { Dialect } from 'kysely'

import { ConnectionMutex, ExpoDialect } from './driver.js'
import { applyEncryptionKey } from './encryption.js'

export type ExpoAdapterParams = {
  database: string
  encryptionKey?: Uint8Array
}

export class ExpoAdapter extends AbstractSQLiteAdapter<{
  Binary: Uint8Array
  JSON: string
  Timestamp: number
}> {
  #database: SQLiteDatabase
  #mutex = new ConnectionMutex()
  #dialect: Dialect
  #closing: Promise<void> | undefined

  constructor(params: ExpoAdapterParams) {
    super()
    this.#database = openDatabaseSync(params.database)
    try {
      if (params.encryptionKey != null) {
        applyEncryptionKey(this.#database, params.encryptionKey)
      }
      this.#database.execSync('PRAGMA foreign_keys = ON')
      const fts = this.#database.getFirstSync<{ enabled: number }>(
        "SELECT sqlite_compileoption_used('ENABLE_FTS5') AS enabled",
      )
      if (fts?.enabled !== 1) this.search = undefined
    } catch (error) {
      this.#database.closeSync()
      throw error
    }
    this.#dialect = new ExpoDialect({
      database: this.#database,
      destroy: () => this.close(),
      mutex: this.#mutex,
    })
  }

  get database(): SQLiteDatabase {
    return this.#database
  }

  get dialect(): Dialect {
    return this.#dialect
  }

  transactionDialect(priority: WritePriority): Dialect {
    return new ExpoDialect({
      database: this.#database,
      destroy: async () => {},
      mutex: this.#mutex,
      priority,
    })
  }

  close(): Promise<void> {
    this.#closing ??= this.#database.closeAsync()
    return this.#closing
  }
}
