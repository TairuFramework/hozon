import type { DatabaseSync, StatementSync } from 'node:sqlite'
import { LRUCache } from '@sozai/cache'

import { withSQLiteErrors } from './errors.js'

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
  startTransactionScope(): void
  endTransactionScope(): void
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
  let scope: { ended: boolean } | null = null
  const statements = new LRUCache<string, StatementSync>({ maxEntries: STATEMENT_CACHE_SIZE })

  function guard<T>(run: () => T): T {
    if (scope && database.isOpen && !database.isTransaction) scope.ended = true
    return scope?.ended ? run() : withSQLiteErrors(run)
  }

  function* iterateRows(rows: IterableIterator<unknown>): IterableIterator<unknown> {
    try {
      while (true) {
        const result = guard(() => rows.next())
        if (result.done) return
        yield result.value
      }
    } finally {
      rows.return?.()
    }
  }

  function getStatement(sql: string): StatementSync {
    let statement = statements.get(sql)
    if (statement === undefined) {
      statement = database.prepare(sql)
      statements.set(sql, statement)
    }
    return statement
  }

  return {
    startTransactionScope(): void {
      scope = { ended: false }
    },
    endTransactionScope(): void {
      scope = null
    },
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
          return guard(() => getStatement(sql).columns().length > 0)
        },
        all(parameters: ReadonlyArray<unknown>): Array<unknown> {
          return guard(() => {
            return getStatement(sql).all(...(bindParameters(parameters) as Array<never>))
          })
        },
        run(parameters: ReadonlyArray<unknown>): {
          changes: number | bigint
          lastInsertRowid: number | bigint
        } {
          const statement = guard(() => getStatement(sql))
          statement.setReadBigInts(true)
          try {
            const result = guard(() => {
              return statement.run(...(bindParameters(parameters) as Array<never>))
            })
            return {
              changes: toMetadataValue(result.changes),
              lastInsertRowid: toMetadataValue(result.lastInsertRowid),
            }
          } finally {
            statement.setReadBigInts(false)
          }
        },
        iterate(parameters: ReadonlyArray<unknown>): IterableIterator<unknown> {
          return iterateRows(
            guard(() => {
              return database
                .prepare(sql)
                .iterate(
                  ...(bindParameters(parameters) as Array<never>),
                ) as IterableIterator<unknown>
            }),
          )
        },
      }
    },
  }
}
