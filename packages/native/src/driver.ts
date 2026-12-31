import {
  AdapterErrors,
  fromNativeError,
  type NativeDBHandle,
  type NativePendingAdmission,
  type NativeSQLite,
  type TxID,
  type WritePriority,
} from '@hozon/adapter'
import {
  type CompiledQuery,
  type DatabaseConnection,
  type DatabaseIntrospector,
  type Dialect,
  type DialectAdapter,
  type Driver,
  type Kysely,
  type QueryCompiler,
  type QueryResult,
  SqliteAdapter,
  SqliteIntrospector,
  SqliteQueryCompiler,
} from 'kysely'

import { serialize } from './serialize.js'

export async function callNative<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (error) {
    throw fromNativeError(error)
  }
}

export type NativeDialectParams = {
  sqlite: NativeSQLite
  database: Promise<NativeDBHandle>
  destroy: () => Promise<void>
  priority?: WritePriority
  admissionTimeoutMs?: number
}

class NativeDialectAdapter extends SqliteAdapter {
  override get supportsMultipleConnections(): boolean {
    return true
  }
}

export class NativeDialect implements Dialect {
  #params: NativeDialectParams
  constructor(params: NativeDialectParams) {
    this.#params = params
  }
  createDriver(): Driver {
    return new NativeDriver(this.#params)
  }
  createQueryCompiler(): QueryCompiler {
    return new SqliteQueryCompiler()
  }
  createAdapter(): DialectAdapter {
    return new NativeDialectAdapter()
  }
  createIntrospector(db: Kysely<unknown>): DatabaseIntrospector {
    return new SqliteIntrospector(db)
  }
}

type AbandonFailure = { admissionID: string; error: unknown }

export class NativeDriver implements Driver {
  #params: NativeDialectParams
  #abandonFailure?: AbandonFailure
  constructor(params: NativeDialectParams) {
    this.#params = params
  }
  async init(): Promise<void> {
    await this.#params.database
  }
  async acquireConnection(): Promise<DatabaseConnection> {
    return new NativeConnection(this.#params.sqlite, await this.#params.database)
  }
  async #abandon(database: NativeDBHandle, admissionID: string): Promise<void> {
    try {
      await callNative(() => this.#params.sqlite.abandon(database, admissionID))
      if (this.#abandonFailure?.admissionID === admissionID) this.#abandonFailure = undefined
    } catch (error) {
      this.#abandonFailure = { admissionID, error }
    }
  }
  async beginTransaction(connection: DatabaseConnection): Promise<void> {
    const native = connection as NativeConnection
    const timeoutMs = this.#params.admissionTimeoutMs
    let expired = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const database = await this.#params.database
    let pending: NativePendingAdmission
    try {
      pending = this.#params.sqlite.beginWrite(database, {
        timeoutMs,
        priority: this.#params.priority ?? 'high',
      })
    } catch (error) {
      throw fromNativeError(error)
    }
    const admission = pending.granted.then(
      async (grant) => {
        if (expired) {
          await this.#abandon(database, grant.admissionID)
          throw AdapterErrors.create('ADMISSION_EXPIRED', {
            message: 'Native admission wait expired after grant',
          })
        }
        return grant
      },
      (error) => {
        throw fromNativeError(error)
      },
    )
    try {
      const grant =
        timeoutMs === undefined
          ? await admission
          : await Promise.race([
              admission,
              new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => {
                  expired = true
                  const failure = this.#abandonFailure
                  void this.#abandon(database, pending.admissionID)
                  reject(
                    AdapterErrors.create('ADMISSION_EXPIRED', {
                      message: 'Native admission wait expired',
                      ...(failure && { cause: failure.error }),
                    }),
                  )
                }, timeoutMs)
              }),
            ])
      this.#abandonFailure = undefined
      native.txID = grant.txID
      native.commitFailure = undefined
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }
  async commitTransaction(connection: DatabaseConnection): Promise<void> {
    const native = connection as NativeConnection
    if (native.txID === null) throw new Error('No active native transaction')
    try {
      await this.#params.sqlite.commit(native.database, native.txID)
      native.txID = null
    } catch (error) {
      const failure = fromNativeError(error)
      native.commitFailure = { error: failure }
      throw failure
    }
  }
  async rollbackTransaction(connection: DatabaseConnection): Promise<void> {
    const native = connection as NativeConnection
    if (native.txID === null) throw new Error('No active native transaction')
    try {
      await this.#params.sqlite.rollback(native.database, native.txID)
      native.txID = null
    } catch (error) {
      throw native.commitFailure ? native.commitFailure.error : fromNativeError(error)
    }
  }
  async releaseConnection(connection: DatabaseConnection): Promise<void> {
    const native = connection as NativeConnection
    if (native.txID !== null) await this.rollbackTransaction(native)
  }
  async destroy(): Promise<void> {
    await this.#params.destroy()
  }
}

export function queryMode(compiled: CompiledQuery): 'read' | 'write' {
  if (compiled.query.kind === 'SelectQueryNode') return 'read'
  if (compiled.query.kind !== 'RawNode') return 'write'
  const text = compiled.sql.replace(
    /--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|\[[^\]]*\]/g,
    ' ',
  )
  const tokens: Array<string> = text.toUpperCase().match(/[A-Z_]+|[()=]/g) ?? []
  const first = tokens[0]
  if (first === 'SELECT' || first === 'VALUES') return 'read'
  if (first === 'EXPLAIN')
    return tokens.some((token) => ['INSERT', 'UPDATE', 'DELETE', 'REPLACE'].includes(token))
      ? 'write'
      : 'read'
  if (first === 'WITH') {
    let depth = 0
    for (const token of tokens.slice(1)) {
      if (token === '(') depth++
      else if (token === ')') depth--
      else if (depth === 0 && token === 'SELECT') return 'read'
      else if (depth === 0 && ['INSERT', 'UPDATE', 'DELETE', 'REPLACE'].includes(token))
        return 'write'
    }
    return 'write'
  }
  if (first === 'PRAGMA') {
    if (tokens.includes('=')) return 'write'
    const name = tokens[tokens[1] === 'MAIN' || tokens[1] === 'TEMP' ? 2 : 1]
    const commands = ['WAL_CHECKPOINT', 'OPTIMIZE', 'INCREMENTAL_VACUUM', 'SHRINK_MEMORY']
    if (commands.includes(name ?? '')) return 'write'
    const readArguments = [
      'TABLE_INFO',
      'TABLE_XINFO',
      'INDEX_INFO',
      'INDEX_XINFO',
      'INDEX_LIST',
      'FOREIGN_KEY_LIST',
      'INTEGRITY_CHECK',
      'QUICK_CHECK',
      'FOREIGN_KEY_CHECK',
    ]
    return !tokens.includes('(') || readArguments.includes(name ?? '') ? 'read' : 'write'
  }
  return 'write'
}

export class NativeConnection implements DatabaseConnection {
  txID: TxID | null = null
  commitFailure: { error: unknown } | undefined
  #sqlite: NativeSQLite
  #database: NativeDBHandle
  constructor(sqlite: NativeSQLite, database: NativeDBHandle) {
    this.#sqlite = sqlite
    this.#database = database
  }
  get database(): NativeDBHandle {
    return this.#database
  }
  async executeQuery<R>(compiled: CompiledQuery): Promise<QueryResult<R>> {
    const mode = queryMode(compiled)
    const parameters = serialize([...compiled.parameters])
    const result = await callNative(() => {
      return this.#sqlite.execute(this.database, this.txID, compiled.sql, parameters, mode)
    })
    const rows = result.rows.map(
      (values) =>
        Object.fromEntries(result.columns.map((column, index) => [column, values[index]])) as R,
    )
    return mode === 'read'
      ? { rows }
      : { rows, numAffectedRows: result.changes, insertId: result.lastInsertRowID }
  }
  streamQuery<R>(): AsyncIterableIterator<QueryResult<R>> {
    throw new Error('Native SQLite driver does not support streaming queries')
  }
}
