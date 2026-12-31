# @hozon/db

## 0.6.0

### Minor Changes

- BREAKING: `withKeyLock` and `withKeyLocks` take one parameters object. The types `WithKeyLockParams` and `WithKeyLocksParams` are exported from `@hozon/db`.

  Before: `withKeyLock(provider, table, key, fn)` and `withKeyLocks(provider, table, keys, fn)`

  After: `withKeyLock({ provider, table, key, fn })` and `withKeyLocks({ provider, table, keys, fn })`

  `@hozon/store-blob` and `@hozon/conformance` use the new calls. `@hozon/blob` takes a parameters object in an internal function only.

## 0.5.8

### Patch Changes

- Add `AnyStoreDefinition` for lists of stores with different tables, and accept it in `HozonDB.register`. `StoreDefinition<unknown, unknown>` no longer accepts them since Kysely 0.29.10.

## 0.5.7

### Patch Changes

- Lock PostgreSQL migrations before schema introspection so concurrent instances with different table prefixes cannot inspect tables being replaced.

## 0.5.6

### Patch Changes

- Add `context.preparedQuery()` and `param()` so stores can compile a fixed-shape query once per table prefix and key, then bind named values on each execute. Prepared queries reject inline values and raw SQL text at prepare time, keep the query node so drivers route reads and writes by kind, and expose `executeQuery()` for the full driver result.

## 0.5.5

### Patch Changes

- Batch PostgreSQL key-lock admission into two SQL round trips regardless of key count, preserving the existing hash identities, signed acquisition order, transaction lifetime, and provider scope coordination.

## 0.5.4

### Patch Changes

- Add optional high and low transaction priorities, defaulting to high. Native SQLite and Expo admit queued high writes first, preserving FIFO within priorities. Admit one waiting low write after eight consecutive high grants without preempting transactions.

## 0.5.3

### Patch Changes

- Expose a native write transaction to Rust callers. `Adapter.nativeTransactionOf` and `HozonDB.nativeTransaction` return the native database handle and txID of the active write transaction (shared by its savepoints), and `@hozon/native` implements them. Conformance gains a `nativeTransactions` capability with cases for shared writes and rejection after commit or rollback. The Rust engine now binds up to SQLite's per-connection variable limit instead of 500 parameters.

## 0.5.2

### Patch Changes

- Add the native SQLite contract and explicit admission expiry policy. Expose transaction loader invalidation, extend native conformance coverage, and introduce the injected Rust SQLite adapter at 0.1.0.

## 0.5.1

### Patch Changes

- Throw `TransactionScopeError` when a root transaction starts inside its active caller transaction on single-connection SQLite. Detect caller context through optional adapter-provided transaction context without runtime probing or platform imports, while preserving unrelated concurrent queueing and transaction-bound nesting.

  Expose optional `StoreProvider.root` identity across scopes, transactions, savepoints, and lock-derived providers so cleanup can open fresh transactions after settlement.

- Updated dependencies:
  - @hozon/adapter@0.3.0

## 0.5.0

### Minor Changes

- Throw the exported StoreAlreadyRegisteredError when a different definition object registers under an existing store name. Re-registering the same object remains a no-op. Packages depending on `@hozon/db`, directly or through another hozon package, take a minor bump with it, so a consumer updating them moves to the breaking `@hozon/db` deliberately.

### Patch Changes

- Skip the migrator when every migration of a store is already applied, so opening an up-to-date store no longer starts a transaction. A second database over a single SQLite connection that is inside a transaction can now open its stores.

## 0.4.0

### Minor Changes

- BREAKING: StoreProvider.isTransactionBound is required. StoreContext gains provider, root, onClose, and compareWrite. Savepoints get distinct store APIs and loaders. Transaction-scoped getStore rejects once close starts. Settled savepoint providers, their derived lock-scoped providers, and bound context operations throw SavepointReleasedError. Store API objects are not guarded. Plain queries through their captured Kysely execute in the still-open outer transaction after savepoint release or rollback. chunk uses iterable semantics, so sparse holes become undefined. Successful savepoint release invalidates remembered loader results registry-wide.

  Add a context factory for HozonDB context extensions, onClose shutdown hooks, transactionRoot identity, withKeyLock/withKeyLocks/KeyLockScopeError, compareWrite/compareText merge policies, and chunk unique support with IN_LIST_CHUNK. Shutdown hooks run outside transactions and use root store APIs obtained before close for SQL.

### Patch Changes

- Updated dependencies:
  - @hozon/adapter@0.2.0

## 0.3.0

### Minor Changes

- Add batch loader, load scopes, store context and batch read primitives.

  `StoreDefinition.createAPI` now receives a third `context: StoreContext` argument. Code that calls a definition's `createAPI(db, adapter)` directly must pass a `StoreContext`.

## 0.2.3

### Patch Changes

- Decode only known JSON columns in log and telemetry stores, preserving nested JSON-looking strings and plain text columns. Remove the global recursive JSON results parser from HozonDB. Custom stores must decode their own JSON columns when drivers return text.

  Update the JSON encoding conformance case to decode its known JSON column explicitly.

## 0.2.0

### Minor Changes

- Store tables honour `tablePrefix`; add `TablePrefixPlugin` and `MigrationContext.tablePrefix`.

## 0.1.0

### Minor Changes

- Initial release.
