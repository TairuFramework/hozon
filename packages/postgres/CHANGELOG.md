# @hozon/postgres

## 0.3.2

### Patch Changes

- Report busy databases and transaction conflicts as temporary errors.

  `DATABASE_BUSY` and `TRANSACTION_CONFLICT` (`HZ08`) mean that the failed statement had no effect. They cover SQLite busy and locked errors in the Node, native and Expo drivers, and the PostgreSQL SQLSTATEs `40001`, `40P01` and `55P03`. These errors no longer have the driver's `code` or `errcode`. The driver's error is in `cause`.

  The native driver needs a binary built from this version.

## 0.3.1

### Patch Changes

- Report lost PostgreSQL connections with shared error codes.

  `CONNECTION_FAILED` and `TRANSACTION_LOST` (`HZ08`) mean that the statement was not sent or that its transaction was rolled back. `CONNECTION_LOST` (`HZ09`) means that the outcome is unknown. These errors no longer have the driver's code, such as `CONNECTION_CLOSED`. The driver's error is in `cause`. Other database errors are unchanged.

## 0.2.1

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
