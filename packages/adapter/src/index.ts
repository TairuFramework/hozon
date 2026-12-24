export { type AdapterErrorReason, AdapterErrors } from './error-registry.js'
export type {
  NativeAdmission,
  NativeBeginOptions,
  NativeDBHandle,
  NativeOpenOptions,
  NativePendingAdmission,
  NativeResult,
  NativeSQLite,
  NativeTransactionRef,
  NativeValue,
  TxID,
} from './native.js'
export { fromNativeError, NATIVE_ERROR_REASONS } from './nativeErrors.js'
export { AbstractPostgresAdapter, type PostgresTypes } from './postgres.js'
export { AbstractSQLiteAdapter, type SQLiteTypes } from './sqlite.js'
export { fromSQLiteError } from './sqliteErrors.js'
export type {
  AbstractAdapter,
  Adapter,
  AdapterTypes,
  ArrayPresenceMode,
  ColumnTypes,
  CreatedAtColumn,
  Functions,
  NullOrderingTerm,
  OrderDirection,
  SearchCapability,
  SearchEntry,
  SearchHit,
  SearchIndex,
  SearchQuery,
  TransactionContext,
  UpdatedAtColumn,
  WritePriority,
} from './types.js'
