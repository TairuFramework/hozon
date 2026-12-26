---
"@hozon/store-log": patch
"@hozon/store-telemetry": patch
---

`queryLogs`, `getTraceLogs` and `getSpans` check each stored row. A row that does not hold a log or a span is left out, and the number of such rows is reported once per call through `@sozai/log`. The row stays in the table.
