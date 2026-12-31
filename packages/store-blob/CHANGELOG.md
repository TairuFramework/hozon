# @hozon/store-blob

## 0.6.0

### Minor Changes

- Move to the breaking `@hozon/db` 0.6.0. Packages that depend on `@hozon/db`, directly or through another Hozon package, take a minor version with it, so that an update does not install a second copy of `@hozon/db`.

- BREAKING: the store has one migration, `0-init`, that creates all its tables. Databases with the former migrations are not upgraded: opening one throws `SchemaVersionError`, and a new database is needed.

### Patch Changes

- BREAKING: `withKeyLock` and `withKeyLocks` take one parameters object. The types `WithKeyLockParams` and `WithKeyLocksParams` are exported from `@hozon/db`.

  Before: `withKeyLock(provider, table, key, fn)` and `withKeyLocks(provider, table, keys, fn)`

  After: `withKeyLock({ provider, table, key, fn })` and `withKeyLocks({ provider, table, keys, fn })`

  `@hozon/store-blob` and `@hozon/conformance` use the new calls. `@hozon/blob` takes a parameters object in an internal function only.

- Updated dependencies:
  - @hozon/db@0.6.0

## 0.5.2

### Patch Changes

- Report native SQLite and blob errors with shared categories and exact reasons. Keep existing error messages.

  Converted native SQLite errors no longer have the code `GenericFailure`. They carry an `HZ` code, and `cause` holds the original error.

## 0.5.1

### Patch Changes

- Publish against `@sozai/codec` 0.5 and `@sozai/json` 0.4, so consumers on the split get one copy of each.

## 0.5.0

### Minor Changes

- Breaking: require `withBlobLocks` around entry, transfer, and deletion-journal mutations. Export `BLOB_LOCK_TABLE` and `withBlobLocks`. Add the `2-byte-deletions` migration and journal methods for durable byte cleanup without changing applied migrations.

  Add migration `3-holders`, bounded ref and release APIs, remote state, and release tracking on creation, promotion, unpin and session completion or reset.

  Add migration `4-fetch-sessions` with independent owner sessions and session chunk manifests. Replace the transfer API with bounded session operations, remove partial state, and replace chunk layouts on promotion.

### Patch Changes

- Updated dependencies:
  - @hozon/adapter@0.3.0

## 0.4.0

### Minor Changes

- Throw the exported StoreAlreadyRegisteredError when a different definition object registers under an existing store name. Re-registering the same object remains a no-op. Packages depending on `@hozon/db`, directly or through another hozon package, take a minor bump with it, so a consumer updating them moves to the breaking `@hozon/db` deliberately.

### Patch Changes

- Updated dependencies:
  - @hozon/db@0.5.0

## 0.3.0

### Minor Changes

- Align with the breaking @hozon/db 0.4.0 and @hozon/adapter 0.2.0 releases.

- Updated dependencies:
  - @hozon/adapter@0.2.0
  - @hozon/db@0.4.0

## 0.2.2

### Patch Changes

- Add getEntries and batch getEntry reads.

- Updated dependencies:
  - @hozon/db@0.3.0

## 0.2.0

### Minor Changes

- WARNING: migration `1-sessions` irreversibly resets existing `partial` entries to `remote-only` and drops their manifests and transfer progress.

  - Add a `contentType` column and entry field.
  - Add the `blob_transfer_sessions` table.
  - Breaking: `beginTransfer` takes a single `BeginTransferParams` object, which includes a `stagingID`.
  - Add `getTransfer`, `getTransferByStagingID`, `touchTransfer`, `listEntries`, `promoteEntry`, `resetTransfer`, and `fillContentType`.

## 0.1.0

### Minor Changes

- Initial release.

### Patch Changes

- Updated dependencies:
  - @hozon/db@0.2.0
