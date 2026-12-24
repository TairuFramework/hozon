# @hozon/node-sqlite

## 0.3.4

### Patch Changes

- Report busy databases and transaction conflicts as temporary errors.

  `DATABASE_BUSY` and `TRANSACTION_CONFLICT` (`HZ08`) mean that the failed statement had no effect. They cover SQLite busy and locked errors in the Node, native and Expo drivers, and the PostgreSQL SQLSTATEs `40001`, `40P01` and `55P03`. These errors no longer have the driver's `code` or `errcode`. The driver's error is in `cause`.

  The native driver needs a binary built from this version.

## 0.3.3

### Patch Changes

- Use @sozai/cache for bounded LRU caches.

## 0.3.2

### Patch Changes

- Reuse prepared statements per connection for `all`, `run` and readers, with a bounded least-recently-used cache of 256 statements. `iterate` keeps a fresh statement. Invalid SQL now throws when the statement first runs, not when it is prepared.

## 0.3.1

### Patch Changes

- Return statement metadata beyond JavaScript's safe integer range as bigint. Previously a row ID above 2^53 made `run()` throw `ERR_OUT_OF_RANGE`, and because SQLite keeps the connection's last-insert row ID, every later statement on that connection, `BEGIN` included, threw as well. Safe values are still returned as numbers.

## 0.3.0

### Minor Changes

- Expose the optional adapter transaction-context contract. Provide transaction context through Node's `AsyncLocalStorage` for single-connection transaction-scope detection. Reject root transaction calls inside active caller transactions while preserving transaction-bound calls, unrelated concurrent queueing, and fresh transactions after settlement.

### Patch Changes

- Updated dependencies:
  - @hozon/adapter@0.3.0

## 0.2.0

### Minor Changes

- Align with the breaking @hozon/db 0.4.0 and @hozon/adapter 0.2.0 releases.

- Updated dependencies:
  - @hozon/adapter@0.2.0

## 0.1.0

### Minor Changes

- Initial release.
