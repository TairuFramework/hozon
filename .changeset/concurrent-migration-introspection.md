---
"@hozon/db": patch
---

Lock PostgreSQL migrations before schema introspection so concurrent instances with different table prefixes cannot inspect tables being replaced.
