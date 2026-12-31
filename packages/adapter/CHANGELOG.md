# @hozon/adapter

## 0.3.8

### Patch Changes

- Column defaults that use `functions.now` take the time of each insert on Postgres. They used to keep the time when the table was created. Tables created before this version keep the old default.

## 0.3.7

### Patch Changes

- Report busy databases and transaction conflicts as temporary errors.

  `DATABASE_BUSY` and `TRANSACTION_CONFLICT` (`HZ08`) mean that the failed statement had no effect. They cover SQLite busy and locked errors in the Node, native and Expo drivers, and the PostgreSQL SQLSTATEs `40001`, `40P01` and `55P03`. These errors no longer have the driver's `code` or `errcode`. The driver's error is in `cause`.

  The native driver needs a binary built from this version.

## 0.3.6

### Patch Changes

- Report lost PostgreSQL connections with shared error codes.

  `CONNECTION_FAILED` and `TRANSACTION_LOST` (`HZ08`) mean that the statement was not sent or that its transaction was rolled back. `CONNECTION_LOST` (`HZ09`) means that the outcome is unknown. These errors no longer have the driver's code, such as `CONNECTION_CLOSED`. The driver's error is in `cause`. Other database errors are unchanged.

## 0.3.5

### Patch Changes

- Report native SQLite and blob errors with shared categories and exact reasons. Keep existing error messages.

  Converted native SQLite errors no longer have the code `GenericFailure`. They carry an `HZ` code, and `cause` holds the original error.

## 0.3.4

### Patch Changes

- Expose optional calling-thread autocommit SQLite reads through executeReadSync. Use a dedicated query-only WAL reader with immediate async fallback on contention, transaction rejection, and close/interrupt draining.

## 0.3.3

### Patch Changes

- Add optional high and low transaction priorities, defaulting to high. Native SQLite and Expo admit queued high writes first, preserving FIFO within priorities. Admit one waiting low write after eight consecutive high grants without preempting transactions.

## 0.3.2

### Patch Changes

- Expose a native write transaction to Rust callers. `Adapter.nativeTransactionOf` and `HozonDB.nativeTransaction` return the native database handle and txID of the active write transaction (shared by its savepoints), and `@hozon/native` implements them. Conformance gains a `nativeTransactions` capability with cases for shared writes and rejection after commit or rollback. The Rust engine now binds up to SQLite's per-connection variable limit instead of 500 parameters.

## 0.3.1

### Patch Changes

- Add the native SQLite contract and explicit admission expiry policy. Expose transaction loader invalidation, extend native conformance coverage, and introduce the injected Rust SQLite adapter at 0.1.0.

## 0.3.0

### Minor Changes

- Expose the optional adapter transaction-context contract. Provide transaction context through Node's `AsyncLocalStorage` for single-connection transaction-scope detection. Reject root transaction calls inside active caller transactions while preserving transaction-bound calls, unrelated concurrent queueing, and fresh transactions after settlement.

## 0.2.1

### Patch Changes

- Array predicates treat a JSON value that is not an array (a scalar, an object or JSON null) as an empty array on both dialects. SQLite no longer matches a scalar equal to a candidate, and Postgres no longer fails the query when `includesAny` meets a scalar. Conformance gains a case for it.

## 0.2.0

### Minor Changes

- Add the optional search capability and portable SearchCapability, SearchIndex, SearchEntry, SearchQuery, and SearchHit types. SQLite uses FTS5 and PostgreSQL uses tsvector with GIN. Search preserves caller transaction and table-prefix rules. SQLocal disables search and Expo detects native FTS5 support.

## 0.1.0

### Minor Changes

- Initial release.
