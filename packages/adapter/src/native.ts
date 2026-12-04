import type { WritePriority } from './types.js'

export type NativeDBHandle = string
export type TxID = string

export type NativeTransactionRef = { database: NativeDBHandle; txID: TxID }

export type NativeValue = null | number | bigint | string | Uint8Array

export type NativeResult = {
  rows: Array<Array<NativeValue>>
  columns: Array<string>
  changes: bigint
  lastInsertRowID: bigint
}

export type NativeAdmission = { admissionID: string; txID: TxID }

export type NativePendingAdmission = {
  readonly admissionID: string
  readonly granted: Promise<NativeAdmission>
}

export type NativeOpenOptions = {
  readers: number
  busyTimeoutMs: number
  journalMode: 'wal'
  expireAdmissions?: boolean
}

export type NativeBeginOptions = { timeoutMs?: number; priority?: WritePriority }

export type NativeSQLite = {
  open(path: string, options: NativeOpenOptions): Promise<NativeDBHandle>
  close(db: NativeDBHandle): Promise<void>
  beginWrite(db: NativeDBHandle, options?: NativeBeginOptions): NativePendingAdmission
  abandon(db: NativeDBHandle, admissionID: string): Promise<void>
  commit(db: NativeDBHandle, txID: TxID): Promise<void>
  rollback(db: NativeDBHandle, txID: TxID): Promise<void>
  executeReadSync?(
    db: NativeDBHandle,
    txID: TxID | null,
    sql: string,
    params: Array<NativeValue>,
  ): NativeResult
  execute(
    db: NativeDBHandle,
    txID: TxID | null,
    sql: string,
    params: Array<NativeValue>,
    mode: 'read' | 'write',
  ): Promise<NativeResult>
}
