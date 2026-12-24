# @hozon/postgres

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
