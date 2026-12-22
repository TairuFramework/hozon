import {
  AbstractSQLiteAdapter,
  fromNativeError,
  type NativeDBHandle,
  type NativeSQLite,
  type NativeTransactionRef,
  type WritePriority,
} from '@hozon/adapter'
import type { DatabaseConnection } from 'kysely'

import { callNative, NativeConnection, NativeDialect } from './driver.js'

export type { NativePendingAdmission, NativeSQLite } from '@hozon/adapter'

export { NativeDialect, NativeDriver } from './driver.js'
export { serialize } from './serialize.js'

export type NativeAdapterParams = {
  sqlite: NativeSQLite
  database: string
  encryptionKey?: Uint8Array
  readers?: number
  busyTimeoutMs?: number
  admissionTimeoutMs?: number
  expireAdmissions?: boolean
}

export class NativeAdapter extends AbstractSQLiteAdapter {
  #database: Promise<NativeDBHandle>
  #params: NativeAdapterParams
  #dialect: NativeDialect
  #closing?: Promise<void>
  constructor(params: NativeAdapterParams) {
    super()
    this.#params = params
    if (params.encryptionKey?.length) throw new Error('SQLCipher encryption is disabled')
    if (
      params.admissionTimeoutMs !== undefined &&
      (!Number.isInteger(params.admissionTimeoutMs) ||
        params.admissionTimeoutMs <= 0 ||
        params.admissionTimeoutMs > 2147483647)
    )
      throw new Error('admissionTimeoutMs must be an integer from 1 to 2147483647')
    try {
      this.#database = params.sqlite
        .open(params.database, {
          readers: params.readers ?? 4,
          busyTimeoutMs: params.busyTimeoutMs ?? 5000,
          journalMode: 'wal',
          expireAdmissions: params.expireAdmissions,
        })
        .catch((error) => {
          throw fromNativeError(error)
        })
    } catch (error) {
      throw fromNativeError(error)
    }
    void this.#database.catch(() => {})
    this.#dialect = new NativeDialect({
      sqlite: params.sqlite,
      database: this.#database,
      destroy: () => this.close(),
      admissionTimeoutMs: params.admissionTimeoutMs,
    })
    this.#close = async () => {
      const database = await this.#database
      return callNative(() => params.sqlite.close(database))
    }
  }
  get database(): Promise<NativeDBHandle> {
    return this.#database
  }
  get dialect(): NativeDialect {
    return this.#dialect
  }
  transactionDialect(priority: WritePriority): NativeDialect {
    return new NativeDialect({
      sqlite: this.#params.sqlite,
      database: this.#database,
      destroy: async () => {},
      admissionTimeoutMs: this.#params.admissionTimeoutMs,
      priority,
    })
  }
  nativeTransactionOf(connection: DatabaseConnection): NativeTransactionRef | null {
    return connection instanceof NativeConnection && connection.txID !== null
      ? { database: connection.database, txID: connection.txID }
      : null
  }
  #close: () => Promise<void>
  close(): Promise<void> {
    this.#closing ??= this.#close()
    return this.#closing
  }
}
