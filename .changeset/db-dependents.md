---
"@hozon/blob": minor
"@hozon/conformance": minor
"@hozon/logtape": minor
"@hozon/otel": minor
"@hozon/provider": minor
"@hozon/store-blob": minor
"@hozon/store-log": minor
"@hozon/store-telemetry": minor
---

Move to the breaking `@hozon/db` 0.6.0. Packages that depend on `@hozon/db`, directly or through another Hozon package, take a minor version with it, so that an update does not install a second copy of `@hozon/db`.
