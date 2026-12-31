---
"@hozon/store-blob": minor
---

BREAKING: the store has one migration, `0-init`, that creates all its tables. Databases with the former migrations are not upgraded: opening one throws `SchemaVersionError`, and a new database is needed.
