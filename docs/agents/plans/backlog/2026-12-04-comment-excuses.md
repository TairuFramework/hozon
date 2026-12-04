# hozon — hacks surfaced by the comment cleanup

The comment audit surfaced the following workarounds and deferred capabilities for follow-up.

Line numbers point to `0d63e49`, the commit before the comment cleanup.

## crates/hozon-sqlite-napi

- `crates/hozon-sqlite-napi/src/api.rs:164`, `crates/hozon-sqlite-napi/src/api.rs:165` — The N-API pending-admission result uses zero as a synthetic admission ID when submission panics before assigning one. — Represent failed submission explicitly instead of satisfying the pending-admission shape with a sentinel ID.

## crates/hozon-sqlite

- `crates/hozon-sqlite/src/engine.rs:720`, `crates/hozon-sqlite/src/engine.rs:721`, `crates/hozon-sqlite/src/engine.rs:722`, `crates/hozon-sqlite/src/engine.rs:723` — Checkpointing is restricted to main to avoid SQLITE_LOCKED from SQLite initialization of a pristine WAL file. — Add an isolated regression for pristine WAL checkpointing and resolve or formally encapsulate the SQLite limitation.

## packages/adapter

- `packages/adapter/src/postgres.ts:135`, `packages/adapter/src/postgres.ts:136`, `packages/adapter/src/postgres.ts:137`, `packages/adapter/src/postgres.ts:138` — Postgres JSON predicates require a text-cast hop to bypass postgres.js parameter re-encoding. — Centralize JSON parameter encoding in the driver boundary and retain numeric and string containment regression coverage.

## packages/blob-backend

- `packages/blob-backend/src/backend.ts:43` — Served and presigned blob URLs are deferred, leaving backends unable to provide remote locators. — Define a capability contract for served and presigned URLs and implement it in applicable backends.

## packages/blob-id

- `packages/blob-id/src/hash-stream.ts:32` — The hash-stream transformer manually extends DOM typings to supply the missing cancel member. — Align the supported Streams and TypeScript declarations so cancellation uses the standard transformer type.

## packages/blob

- `packages/blob/test/locking-postgres.ts:14` — Blob Postgres tests dynamically import the integration harness with a handwritten type assertion to evade the package TypeScript root. — Extract the shared Postgres harness into a typed test utility package.

## packages/db

- `packages/db/src/db.ts:198`, `packages/db/src/dialect.ts:11` — Hozon wraps SQLite dialects to override Kysely transactional-DDL reporting and avoid partial migrations. — Fix transactional-DDL capability reporting upstream and remove the redundant wrapper after all supported drivers adopt it.
- `packages/db/src/db.ts:781`, `packages/db/src/db.ts:782` — Hozon bypasses an otherwise empty Kysely migration transaction because another instance can hold the shared SQLite connection. — Provide connection-aware migration coordination or an upstream no-op migration path without opening a transaction.
- `packages/db/src/table-prefix.ts:29` — Table-prefix transformation duplicates Kysely root-node kinds because its root-node guard is internal. — Expose and consume a supported Kysely root-node predicate rather than maintaining the duplicated list.

## packages/expo

- `packages/expo/metro/empty.cjs:1`, `packages/expo/metro/index.cjs:5`, `packages/expo/metro/index.cjs:6`, `packages/expo/metro/index.cjs:7` — The Expo Metro resolver substitutes an empty module for Kysely FileMigrationProvider because Hermes cannot compile its dynamic import. — Use a Hermes-compatible migration entry upstream and remove the empty-module resolver substitution.
