import { AdapterErrors } from '@hozon/adapter'
import {
  type AbortableOperationOptions,
  type CompiledQuery,
  type ControlConnectionProvider,
  type DatabaseConnection,
  type Driver,
  isAbortedTransactionError,
  type QueryCompiler,
  type QueryResult,
  type TransactionSettings,
} from 'kysely'

import { fromConnectError, fromStatementError } from './connection-errors.js'
import { getTransactionControl, isUndoneByError } from './transaction-control.js'

type Transaction = { ended: boolean; mayCommit: boolean }

class PostgresConnection implements DatabaseConnection {
  #connection: DatabaseConnection
  #lastFailure: { error: unknown } | null = null
  #transaction: Transaction | null = null

  constructor(connection: DatabaseConnection) {
    this.#connection = connection
  }

  get connection(): DatabaseConnection {
    return this.#connection
  }

  async begin(run: () => Promise<void>): Promise<void> {
    const transaction = { ended: false, mayCommit: false }
    this.#transaction = transaction
    try {
      await run()
    } catch (error) {
      transaction.mayCommit = true
      this.#transaction = null
      throw error
    }
  }

  async commit(run: () => Promise<void>): Promise<void> {
    try {
      await run()
      this.#transaction = null
    } catch (error) {
      if (isAbortedTransactionError(error)) this.#transaction = null
      throw error
    }
  }

  async rollback(run: () => Promise<void>): Promise<void> {
    const previous = this.#lastFailure
    try {
      await run()
    } catch (error) {
      if (AdapterErrors.isDirect(error, 'TRANSACTION_LOST')) return
      if (previous && AdapterErrors.isDirect(error, 'CONNECTION_LOST')) throw previous.error
      throw error
    } finally {
      this.#transaction = null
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
      const result = await this.#connection.executeQuery<R>(query, options)
      this.#lastFailure = null
      return result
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
      this.#lastFailure = null
    } catch (error) {
      throw convert(error)
    }
  }

  #prepareSend(query: CompiledQuery): (error: unknown) => unknown {
    const transaction = this.#transaction
    const afterEnd = transaction?.ended === true
    const control = getTransactionControl(query)
    if (transaction && control !== 'none') transaction.ended = true
    if (transaction && control === 'unknown') transaction.mayCommit = true

    return (error) => {
      const failure = fromStatementError(error, {
        transactionUndone: transaction !== null && !afterEnd && !transaction.mayCommit,
        statementUndone:
          !afterEnd && isUndoneByError(query.sql, { control, inTransaction: transaction !== null }),
      })
      this.#lastFailure = { error: failure }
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
    await (connection as PostgresConnection).commit(() => {
      return this.#driver.commitTransaction(connection)
    })
  }

  async rollbackTransaction(connection: DatabaseConnection): Promise<void> {
    await (connection as PostgresConnection).rollback(() => {
      return this.#driver.rollbackTransaction(connection)
    })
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
