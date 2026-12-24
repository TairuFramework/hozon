---
"@hozon/adapter": patch
"@hozon/postgres": patch
---

Report lost PostgreSQL connections with shared error codes.

`CONNECTION_FAILED` and `TRANSACTION_LOST` (`HZ08`) mean that the statement was not sent or that its transaction was rolled back. `CONNECTION_LOST` (`HZ09`) means that the outcome is unknown. These errors no longer have the driver's code, such as `CONNECTION_CLOSED`. The driver's error is in `cause`. Other database errors are unchanged.
