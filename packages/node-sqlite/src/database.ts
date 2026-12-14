import type { DatabaseSync, StatementSync } from 'node:sqlite'
import { LRUCache } from '@sozai/cache'

const STATEMENT_CACHE_SIZE = 256

type WrappedStatement = {
  readonly reader: boolean
  all(parameters: ReadonlyArray<unknown>): Array<unknown>
  run(parameters: ReadonlyArray<unknown>): {
    changes: number | bigint
    lastInsertRowid: number | bigint
  }
  iterate(parameters: ReadonlyArray<unknown>): IterableIterator<unknown>
}

export type WrappedDatabase = {
  close(): void
  prepare(sql: string): WrappedStatement
}

function bindParameters(parameters: ReadonlyArray<unknown>): Array<unknown> {
  return parameters.map((value) => (typeof value === 'boolean' ? Number(value) : value))
}

function toMetadataValue(value: number | bigint): number | bigint {
  if (typeof value === 'number') {
    return value
  }
  return value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER)
    ? Number(value)
    : value
}

export function wrapDatabase(database: DatabaseSync): WrappedDatabase {
  let closed = false
  const statements = new LRUCache<string, StatementSync>({ maxEntries: STATEMENT_CACHE_SIZE })

  function getStatement(sql: string): StatementSync {
    let statement = statements.get(sql)
    if (statement === undefined) {
      statement = database.prepare(sql)
      statements.set(sql, statement)
    }
    return statement
  }

  return {
    close(): void {
      if (closed) {
        return
      }
      closed = true
      statements.clear()
      database.close()
    },
    prepare(sql: string): WrappedStatement {
      return {
        get reader(): boolean {
          return getStatement(sql).columns().length > 0
        },
        all(parameters: ReadonlyArray<unknown>): Array<unknown> {
          return getStatement(sql).all(...(bindParameters(parameters) as Array<never>))
        },
        run(parameters: ReadonlyArray<unknown>): {
          changes: number | bigint
          lastInsertRowid: number | bigint
        } {
          const statement = getStatement(sql)
          statement.setReadBigInts(true)
          try {
            const result = statement.run(...(bindParameters(parameters) as Array<never>))
            return {
              changes: toMetadataValue(result.changes),
              lastInsertRowid: toMetadataValue(result.lastInsertRowid),
            }
          } finally {
            statement.setReadBigInts(false)
          }
        },
        iterate(parameters: ReadonlyArray<unknown>): IterableIterator<unknown> {
          const statement = database.prepare(sql)
          return statement.iterate(
            ...(bindParameters(parameters) as Array<never>),
          ) as IterableIterator<unknown>
        },
      }
    },
  }
}
