# @hozon/conformance

## 0.4.0

### Minor Changes

- Move to the breaking `@hozon/db` 0.6.0. Packages that depend on `@hozon/db`, directly or through another Hozon package, take a minor version with it, so that an update does not install a second copy of `@hozon/db`.

### Patch Changes

- BREAKING: `withKeyLock` and `withKeyLocks` take one parameters object. The types `WithKeyLockParams` and `WithKeyLocksParams` are exported from `@hozon/db`.

  Before: `withKeyLock(provider, table, key, fn)` and `withKeyLocks(provider, table, keys, fn)`

  After: `withKeyLock({ provider, table, key, fn })` and `withKeyLocks({ provider, table, keys, fn })`

  `@hozon/store-blob` and `@hozon/conformance` use the new calls. `@hozon/blob` takes a parameters object in an internal function only.

- Updated dependencies:
  - @hozon/db@0.6.0
  - @hozon/store-log@0.5.0
  - @hozon/store-telemetry@0.5.0

## 0.3.4

### Patch Changes

- Adopt @sozai/bytes for varints, byte comparisons and concatenation.

## 0.3.3

### Patch Changes

- Expose a native write transaction to Rust callers. `Adapter.nativeTransactionOf` and `HozonDB.nativeTransaction` return the native database handle and txID of the active write transaction (shared by its savepoints), and `@hozon/native` implements them. Conformance gains a `nativeTransactions` capability with cases for shared writes and rejection after commit or rollback. The Rust engine now binds up to SQLite's per-connection variable limit instead of 500 parameters.

## 0.3.2

### Patch Changes

- Add the native SQLite contract and explicit admission expiry policy. Expose transaction loader invalidation, extend native conformance coverage, and introduce the injected Rust SQLite adapter at 0.1.0.

## 0.3.1

### Patch Changes

- Updated dependencies:
  - @hozon/adapter@0.3.0

## 0.3.0

### Minor Changes

- Throw the exported StoreAlreadyRegisteredError when a different definition object registers under an existing store name. Re-registering the same object remains a no-op. Packages depending on `@hozon/db`, directly or through another hozon package, take a minor bump with it, so a consumer updating them moves to the breaking `@hozon/db` deliberately.

### Patch Changes

- Array predicates treat a JSON value that is not an array (a scalar, an object or JSON null) as an empty array on both dialects. SQLite no longer matches a scalar equal to a candidate, and Postgres no longer fails the query when `includesAny` meets a scalar. Conformance gains a case for it.

- Updated dependencies:
  - @hozon/db@0.5.0
  - @hozon/store-log@0.4.0
  - @hozon/store-telemetry@0.4.0

## 0.2.0

### Minor Changes

- Align with the breaking @hozon/db 0.4.0 and @hozon/adapter 0.2.0 releases.

- Exercise sync, search, savepoint loader invalidation, released-provider child hooks, and root SQL from scoped shutdown hooks through every portable driver harness.

- Updated dependencies:
  - @hozon/adapter@0.2.0
  - @hozon/db@0.4.0
  - @hozon/store-log@0.3.0
  - @hozon/store-telemetry@0.3.0

## 0.1.4

### Patch Changes

- Updated dependencies:
  - @hozon/db@0.3.0

## 0.1.3

### Patch Changes

- Decode only known JSON columns in log and telemetry stores, preserving nested JSON-looking strings and plain text columns. Remove the global recursive JSON results parser from HozonDB. Custom stores must decode their own JSON columns when drivers return text.

  Update the JSON encoding conformance case to decode its known JSON column explicitly.

## 0.1.1

### Patch Changes

- Updated dependencies:
  - @hozon/db@0.2.0
  - @hozon/store-log@0.2.0
  - @hozon/store-telemetry@0.2.0

## 0.1.0

### Minor Changes

- Initial release.
