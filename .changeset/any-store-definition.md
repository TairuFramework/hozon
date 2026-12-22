---
"@hozon/db": patch
---

Add `AnyStoreDefinition` for lists of stores with different tables, and accept it in `HozonDB.register`. `StoreDefinition<unknown, unknown>` no longer accepts them since Kysely 0.29.10.
