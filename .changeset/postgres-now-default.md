---
"@hozon/adapter": patch
---

Column defaults that use `functions.now` take the time of each insert on Postgres. They used to keep the time when the table was created. Tables created before this version keep the old default.
