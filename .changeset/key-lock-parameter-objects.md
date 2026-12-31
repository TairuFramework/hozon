---
"@hozon/db": patch
"@hozon/blob": patch
"@hozon/store-blob": patch
"@hozon/conformance": patch
---

BREAKING: `withKeyLock` and `withKeyLocks` take one parameters object. The types `WithKeyLockParams` and `WithKeyLocksParams` are exported from `@hozon/db`.

Before: `withKeyLock(provider, table, key, fn)` and `withKeyLocks(provider, table, keys, fn)`

After: `withKeyLock({ provider, table, key, fn })` and `withKeyLocks({ provider, table, keys, fn })`

`@hozon/store-blob` and `@hozon/conformance` use the new calls. `@hozon/blob` takes a parameters object in an internal function only.
