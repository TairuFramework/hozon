# @hozon/node-sqlite

Node.js SQLite driver using the built-in `node:sqlite` module. Requires Node 24 or later.

```sh
pnpm add @hozon/node-sqlite @hozon/db
```

```ts
import { HozonDB } from '@hozon/db'
import { NodeSQLiteAdapter } from '@hozon/node-sqlite'

const db = new HozonDB({ adapter: new NodeSQLiteAdapter({ database: 'app.sqlite' }) })
```

The adapter provides transaction context through Node's `AsyncLocalStorage`.
Root `withTransaction` calls inside an active caller transaction throw `TransactionScopeError`.
Use the supplied transaction provider, or a service view bound through `using(tx)`, inside the callback.
Unrelated concurrent calls queue normally. Context becomes inactive when the callback settles, including after rollback.

## Busy database

SQLite reports a database that another connection is using as busy or locked. The adapter reports these errors with code `HZ08` and a reason from `AdapterErrors` in `@hozon/adapter`. The error from `node:sqlite`, with its `errcode`, is in `cause`.

- `DATABASE_BUSY`: another connection holds a lock, and `busyTimeout` has passed.
- `TRANSACTION_CONFLICT`: another connection wrote after this transaction started reading. SQLite does not wait in this case.

The failed statement had no effect. Inside a transaction, run the whole transaction again.
A `COMMIT` that is busy stores nothing. The transaction stays open until it is rolled back. `db.transaction()` and `HozonDB` do this themselves.
After a busy `commit()` of a transaction from `db.startTransaction()`, call `rollback()` before trying again. The adapter has one connection, and the open transaction keeps it.
If raw SQL ends the transaction inside its callback, later busy errors in that callback are not changed.

See the [driver reference](../../docs/reference/drivers.md).
