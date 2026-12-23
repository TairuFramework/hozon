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
| `CONNECTION_FAILED` | `HZ08` | The statement was not sent. There was no connection, or this one was already lost. |
| `TRANSACTION_LOST` | `HZ08` | The connection was lost before `COMMIT` was sent, so the server rolls the transaction back. Run the whole transaction again. |
| `CONNECTION_LOST` | `HZ09` | The connection was lost during `COMMIT`, or during a statement outside a transaction. It may have run. |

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

Other database errors, such as constraint violations and deadlocks, are not changed. Their `code` is the SQLSTATE.

See the [driver reference](../../docs/reference/drivers.md).
