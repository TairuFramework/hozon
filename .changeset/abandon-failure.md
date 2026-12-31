---
"@hozon/native": patch
---

Keep the failure when an expired write admission cannot be given back. If a later wait of the same driver expires, its `ADMISSION_EXPIRED` error has that failure as its `cause`.
