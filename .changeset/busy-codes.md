---
"@hozon/adapter": patch
"@hozon/node-sqlite": patch
"@hozon/native": patch
"@hozon/expo": patch
"@hozon/postgres": patch
"@hozon/blob": patch
---

Report busy databases and transaction conflicts as temporary errors.

`DATABASE_BUSY` and `TRANSACTION_CONFLICT` (`HZ08`) mean that the failed statement had no effect. They cover SQLite busy and locked errors in the Node, native and Expo drivers, and the PostgreSQL SQLSTATEs `40001`, `40P01` and `55P03`. These errors no longer have the driver's `code` or `errcode`. The driver's error is in `cause`.

The native driver needs a binary built from this version.
