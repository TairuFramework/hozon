# @hozon/blob

## 0.5.0

### Minor Changes

- Move to the breaking `@hozon/db` 0.6.0. Packages that depend on `@hozon/db`, directly or through another Hozon package, take a minor version with it, so that an update does not install a second copy of `@hozon/db`.

### Patch Changes

- BREAKING: `withKeyLock` and `withKeyLocks` take one parameters object. The types `WithKeyLockParams` and `WithKeyLocksParams` are exported from `@hozon/db`.

  Before: `withKeyLock(provider, table, key, fn)` and `withKeyLocks(provider, table, keys, fn)`

  After: `withKeyLock({ provider, table, key, fn })` and `withKeyLocks({ provider, table, keys, fn })`

  `@hozon/store-blob` and `@hozon/conformance` use the new calls. `@hozon/blob` takes a parameters object in an internal function only.

- Updated dependencies:
  - @hozon/db@0.6.0
  - @hozon/store-blob@0.6.0

## 0.4.4

### Patch Changes

- Report busy databases and transaction conflicts as temporary errors.

  `DATABASE_BUSY` and `TRANSACTION_CONFLICT` (`HZ08`) mean that the failed statement had no effect. They cover SQLite busy and locked errors in the Node, native and Expo drivers, and the PostgreSQL SQLSTATEs `40001`, `40P01` and `55P03`. These errors no longer have the driver's `code` or `errcode`. The driver's error is in `cause`.

  The native driver needs a binary built from this version.

## 0.4.3

### Patch Changes

- Report native SQLite and blob errors with shared categories and exact reasons. Keep existing error messages.

  Converted native SQLite errors no longer have the code `GenericFailure`. They carry an `HZ` code, and `cause` holds the original error.

## 0.4.2

### Patch Changes

- Adopt @sozai/bytes for varints, byte comparisons and concatenation.

## 0.4.1

### Patch Changes

- A write of bytes already held locally restarts their grace, so `collect` cannot delete a blob a writer was just told is stored before it adds a ref.

## 0.4.0

### Minor Changes

- Breaking: remove the configurable blob lock. Coordinate mutations through database transaction locks and bind caller transactions with `using(provider)` and lock-scoped `withLocks` views. Add durable deletion replay through `drainByteDeletions`, rollback byte reclaim, shared staging protection, writes-only `maxStagingBytes`, and bounded PostgreSQL deadlock retry for service-owned transactions.

  Run locked metadata statements before final byte publication, preserving intact staging across statement-deadlock retries. Retain prepared writes across `writeWith` attempts and preserve the original error when retry bytes no longer exist. Cleanup uses the lifetime-independent provider root and a dependency-free logger contract.

  Add opaque holder refs, release-based collection, referenced-delete protection with force, remote eviction, byte reconciliation, and one-shot maintenance. Remote fetches require the verified chunk size and digests.

  Add independent per-owner fetch sessions, abort by owner or owner prefix, transfer pagination, and staging limits including fetch sessions. Remove partial state. Accept remote fetch manifests at another chunk size and replace the verified layout on completion.

- Breaking: blob IDs now start with the codec's multicodec code, so another hash can coexist under a new code. `blake3Codec` encodes `varint(0x1e) || varint(contentLength) || BLAKE3-256 digest` and `decode` rejects any other leading code. `BlobIDCodec` gains a required `code` field. IDs from earlier versions no longer decode.

### Patch Changes

- Updated dependencies:
  - @hozon/blob-backend@0.3.0
  - @hozon/blob-id@0.2.0
  - @hozon/store-blob@0.5.0

## 0.3.0

### Minor Changes

- Throw the exported StoreAlreadyRegisteredError when a different definition object registers under an existing store name. Re-registering the same object remains a no-op. Packages depending on `@hozon/db`, directly or through another hozon package, take a minor bump with it, so a consumer updating them moves to the breaking `@hozon/db` deliberately.

### Patch Changes

- Updated dependencies:
  - @hozon/db@0.5.0
  - @hozon/store-blob@0.4.0

## 0.2.0

### Minor Changes

- Align with the breaking @hozon/db 0.4.0 and @hozon/adapter 0.2.0 releases.

- Updated dependencies:
  - @hozon/db@0.4.0
  - @hozon/store-blob@0.3.0

## 0.1.1

### Patch Changes

- Read entries fresh under the blob lock.

- Updated dependencies:
  - @hozon/db@0.3.0

## 0.1.0

### Minor Changes

- Initial release.

### Patch Changes

- Updated dependencies:
  - @hozon/blob-backend@0.2.0
  - @hozon/store-blob@0.2.0
