import { type DatabaseConnection, type Driver, SqliteDialect, SqliteDriver } from 'kysely'

import type { WrappedDatabase } from './database.js'

class NodeSQLiteDriver extends SqliteDriver {
  #database: WrappedDatabase

  constructor(database: WrappedDatabase) {
    super({ database })
    this.#database = database
  }

  override async beginTransaction(connection: DatabaseConnection): Promise<void> {
    await super.beginTransaction(connection)
    this.#database.startTransactionScope()
  }

  override async commitTransaction(connection: DatabaseConnection): Promise<void> {
    await super.commitTransaction(connection)
    this.#database.endTransactionScope()
  }

  override async rollbackTransaction(connection: DatabaseConnection): Promise<void> {
    try {
      await super.rollbackTransaction(connection)
    } finally {
      this.#database.endTransactionScope()
    }
  }
}

export class NodeSQLiteDialect extends SqliteDialect {
  #database: WrappedDatabase

  constructor(database: WrappedDatabase) {
    super({ database })
    this.#database = database
  }

  override createDriver(): Driver {
    return new NodeSQLiteDriver(this.#database)
  }
}
