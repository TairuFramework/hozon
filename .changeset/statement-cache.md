---
'@hozon/node-sqlite': patch
---

Reuse prepared statements per connection for `all`, `run` and readers, with a bounded least-recently-used cache of 256 statements. `iterate` keeps a fresh statement. Invalid SQL now throws when the statement first runs, not when it is prepared.
