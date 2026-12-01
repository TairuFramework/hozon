---
"@hozon/db": patch
---

Add `context.preparedQuery()` and `param()` so stores can compile a fixed-shape query once per table prefix and key, then bind named values on each execute.
