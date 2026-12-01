---
"@hozon/db": patch
---

Add `context.preparedQuery()` and `param()` so stores can compile a fixed-shape query once per table prefix and key, then bind named values on each execute. Prepared queries reject inline values and raw SQL text at prepare time, keep the query node so drivers route reads and writes by kind, and expose `executeQuery()` for the full driver result.
