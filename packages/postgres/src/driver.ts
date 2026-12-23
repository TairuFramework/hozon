import {
  type AbortableOperationOptions,
  type CompiledQuery,
  type ControlConnectionProvider,
  type DatabaseConnection,
  type Driver,
  type QueryCompiler,
  QueryNode,
  type QueryResult,
  type TransactionSettings,
} from 'kysely'

import { fromConnectError, fromStatementError } from './connection-errors.js'

type Transaction = { mayCommit: boolean }

type TransactionControl = 'none' | 'rollback' | 'unknown'

function transactionControl(query: CompiledQuery): TransactionControl {
  if (QueryNode.is(query.query) || query.parameters.length > 0) return 'none'
  if (/^\s*(?:abort|rollback)\s*;?\s*$/i.test(query.sql)) return 'rollback'
  const text = query.sql.replace(/\brollback\s+to\b/gi, '')
  return /\b(?:abort|commit|end|prepare|rollback)\b/i.test(text) ? 'unknown' : 'none'
}

class PostgresConnection implements DatabaseConnection {
  #connection: DatabaseConnection
  #failure: unknown
  #transaction: Transaction | null = null

  constructor(connection: DatabaseConnection) {
    this.#connection = connection
  }

  get connection(): DatabaseConnection {
    return this.#connection
  }

  get failure(): unknown {
    return this.#failure
  }

  async begin(run: () => Promise<void>): Promise<void> {
    const transaction = { mayCommit: false }
    this.#transaction = transaction
    try {
      await run()
    } catch (error) {
      transaction.mayCommit = true
      this.#transaction = null
      throw error
    }
  }

  async cancelQuery(provider: ControlConnectionProvider): Promise<void> {
    await this.#connection.cancelQuery?.(provider)
  }

  async collectSessionInfo(): Promise<void> {
    await this.#connection.collectSessionInfo?.()
  }

  async killSession(provider: ControlConnectionProvider): Promise<void> {
    await this.#connection.killSession?.(provider)
  }

  async executeQuery<R>(
    query: CompiledQuery,
    options?: AbortableOperationOptions,
  ): Promise<QueryResult<R>> {
    const convert = this.#prepareSend(query)
    try {
      return await this.#connection.executeQuery<R>(query, options)
    } catch (error) {
      throw convert(error)
    }
  }

  async *streamQuery<R>(
    query: CompiledQuery,
    chunkSize: number,
    options?: AbortableOperationOptions,
  ): AsyncIterableIterator<QueryResult<R>> {
    const convert = this.#prepareSend(query)
    try {
      yield* this.#connection.streamQuery<R>(query, chunkSize, options)
    } catch (error) {
      throw convert(error)
    }
  }

  #prepareSend(query: CompiledQuery): (error: unknown) => unknown {
    const transaction = this.#transaction
    const alreadyLost = this.#failure !== undefined
    const control = transactionControl(query)
    if (control !== 'none') this.#transaction = null
    if (control === 'unknown' && transaction) transaction.mayCommit = true

    return (error) => {
      const undone = transaction !== null && !transaction.mayCommit
      const failure = fromStatementError(
        error,
        undone ? 'TRANSACTION_LOST' : alreadyLost ? 'CONNECTION_FAILED' : 'CONNECTION_LOST',
      )
      if (failure !== error) this.#failure ??= failure
      return failure
    }
  }
}

export type PostgresDriverParams = {
  driver: Driver
  destroy: () => Promise<void>
}

export class PostgresDriver implements Driver {
  #driver: Driver
  #destroy: () => Promise<void>

  constructor(params: PostgresDriverParams) {
    this.#driver = params.driver
    this.#destroy = params.destroy
  }

  async init(options?: AbortableOperationOptions): Promise<void> {
    await this.#driver.init(options)
  }

  async acquireConnection(options?: AbortableOperationOptions): Promise<DatabaseConnection> {
    try {
      return new PostgresConnection(await this.#driver.acquireConnection(options))
    } catch (error) {
      throw fromConnectError(error)
    }
  }

  async beginTransaction(
    connection: DatabaseConnection,
    settings: TransactionSettings,
  ): Promise<void> {
    await (connection as PostgresConnection).begin(() => {
      return this.#driver.beginTransaction(connection, settings)
    })
  }

  async commitTransaction(connection: DatabaseConnection): Promise<void> {
    await this.#driver.commitTransaction(connection)
  }

  async rollbackTransaction(connection: DatabaseConnection): Promise<void> {
    try {
      await this.#driver.rollbackTransaction(connection)
    } catch (error) {
      throw (connection as PostgresConnection).failure ?? error
    }
  }

  async savepoint(
    connection: DatabaseConnection,
    name: string,
    compileQuery: QueryCompiler['compileQuery'],
  ): Promise<void> {
    await this.#driver.savepoint?.(connection, name, compileQuery)
  }

  async rollbackToSavepoint(
    connection: DatabaseConnection,
    name: string,
    compileQuery: QueryCompiler['compileQuery'],
  ): Promise<void> {
    await this.#driver.rollbackToSavepoint?.(connection, name, compileQuery)
  }

  async releaseSavepoint(
    connection: DatabaseConnection,
    name: string,
    compileQuery: QueryCompiler['compileQuery'],
  ): Promise<void> {
    await this.#driver.releaseSavepoint?.(connection, name, compileQuery)
  }

  async releaseConnection(
    connection: DatabaseConnection,
    options?: AbortableOperationOptions,
  ): Promise<void> {
    await this.#driver.releaseConnection((connection as PostgresConnection).connection, options)
  }

  async destroy(): Promise<void> {
    await this.#destroy()
  }
}
