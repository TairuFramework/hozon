# @hozon/postgres

PostgreSQL driver backed by postgres.js and Kysely. Requires Node 24 or later.

```sh
pnpm add @hozon/postgres @hozon/db
```

```ts
import { HozonDB } from '@hozon/db'
import { PostgresAdapter } from '@hozon/postgres'

const db = new HozonDB({ adapter: new PostgresAdapter({ url: process.env.DATABASE_URL! }) })
```

## Connection errors

A lost or refused connection is reported with an `HZ` code from `AdapterErrors` in `@hozon/adapter`. The driver's error is in `cause`.

| Reason | Code | Meaning |
|---|---|---|
| `CONNECTION_FAILED` | `HZ08` | No connection could be opened, or the adapter is closed. The statement was not sent. |
| `TRANSACTION_LOST` | `HZ08` | The connection was lost before `COMMIT` was sent, so the server rolls the transaction back. Run the whole transaction again. |
| `CONNECTION_LOST` | `HZ09` | The connection was lost during `COMMIT`, or during a statement outside a transaction. It may have run. This is also the answer when the adapter cannot tell. |

```ts
import { hasCategory } from '@sozai/error'

try {
  await db.withTransaction(run)
} catch (error) {
  if (hasCategory(error, 'unavailable')) await retryLater()
  else if (hasCategory(error, 'outcomeUnknown')) await checkWhatWasStored()
  else throw error
}
```

## Busy database and conflicts

| Reason | Code | SQLSTATE in `cause` | Meaning |
|---|---|---|---|
| `DATABASE_BUSY` | `HZ08` | `55P03` | Another transaction holds a lock that the statement needs. |
| `TRANSACTION_CONFLICT` | `HZ08` | `40001`, `40P01` | The transaction lost a serialization conflict or a deadlock. |

The failed statement had no effect. Inside a transaction, run the whole transaction again.
The error is not changed when the statement could have stored a part of its work, such as a `DO` block or a `CALL` outside a transaction, or any statement after raw SQL that may have ended the transaction.
When `commit()` fails on a transaction from `db.startTransaction()`, call `rollback()` before trying again, which also releases the connection.

Other database errors, such as constraint violations, are not changed. Their `code` is the SQLSTATE.

If the connection is lost during a rollback, the error that caused the rollback is reported. The server has undone the transaction.

See the [driver reference](../../docs/reference/drivers.md).
