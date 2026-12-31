# @hozon/native

## 0.1.7

### Patch Changes

- Keep the failure when an expired write admission cannot be given back. If a later wait of the same driver expires, its `ADMISSION_EXPIRED` error has that failure as its `cause`.

## 0.1.6

### Patch Changes

- Report busy databases and transaction conflicts as temporary errors.

  `DATABASE_BUSY` and `TRANSACTION_CONFLICT` (`HZ08`) mean that the failed statement had no effect. They cover SQLite busy and locked errors in the Node, native and Expo drivers, and the PostgreSQL SQLSTATEs `40001`, `40P01` and `55P03`. These errors no longer have the driver's `code` or `errcode`. The driver's error is in `cause`.

  The native driver needs a binary built from this version.

## 0.1.5

### Patch Changes

- Report native SQLite and blob errors with shared categories and exact reasons. Keep existing error messages.

  Converted native SQLite errors no longer have the code `GenericFailure`. They carry an `HZ` code, and `cause` holds the original error.

## 0.1.4

### Patch Changes

- Expose optional calling-thread autocommit SQLite reads through executeReadSync. Use a dedicated query-only WAL reader with immediate async fallback on contention, transaction rejection, and close/interrupt draining.

## 0.1.3

### Patch Changes

- Add optional high and low transaction priorities, defaulting to high. Native SQLite and Expo admit queued high writes first, preserving FIFO within priorities. Admit one waiting low write after eight consecutive high grants without preempting transactions.

## 0.1.2

### Patch Changes

- Refresh cached SQLite query columns after schema changes, including queries that return no rows.

## 0.1.1

### Patch Changes

- Expose a native write transaction to Rust callers. `Adapter.nativeTransactionOf` and `HozonDB.nativeTransaction` return the native database handle and txID of the active write transaction (shared by its savepoints), and `@hozon/native` implements them. Conformance gains a `nativeTransactions` capability with cases for shared writes and rejection after commit or rollback. The Rust engine now binds up to SQLite's per-connection variable limit instead of 500 parameters.

## 0.1.0

### Minor Changes

- Add the native SQLite contract and explicit admission expiry policy. Expose transaction loader invalidation, extend native conformance coverage, and introduce the injected Rust SQLite adapter at 0.1.0.

### Patch Changes

- Updated dependencies:
  - @hozon/adapter@0.3.1
