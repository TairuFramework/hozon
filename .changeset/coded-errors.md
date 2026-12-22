---
"@hozon/adapter": patch
"@hozon/native": patch
"@hozon/blob": patch
"@hozon/blob-id": patch
"@hozon/store-blob": patch
---

Report native SQLite and blob errors with shared categories and exact reasons. Keep existing error messages.

Converted native SQLite errors no longer have the code `GenericFailure`. They carry an `HZ` code, and `cause` holds the original error.
