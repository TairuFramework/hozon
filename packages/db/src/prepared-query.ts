import { CompiledQuery, type Kysely } from 'kysely'

import { PreparedQueryError } from './errors.js'

export type PreparedQuery<TDB, TRow> = {
  /** Compiled SQL, with the store's table prefix applied. */
  readonly sql: string
  execute(db: Kysely<TDB>, values: Record<string, unknown>): Promise<Array<TRow>>
}

class Placeholder {
  #name: string

  constructor(name: string) {
    this.#name = name
    Object.freeze(this)
  }

  get name(): string {
    return this.#name
  }
}

/** Named placeholder for a value bound when a prepared query executes. */
export function param<T>(name: string): T {
  return new Placeholder(name) as T
}

/** Throws if the compiled query has a parameter that is not a `param()` placeholder. */
export function compilePrepared<TDB, TRow>(
  compiled: CompiledQuery<TRow>,
): PreparedQuery<TDB, TRow> {
  const names = compiled.parameters.map((parameter, index) => {
    if (!(parameter instanceof Placeholder)) {
      throw new PreparedQueryError(
        `Prepared query parameter ${index + 1} is a literal value, use param() instead`,
      )
    }
    return parameter.name
  })
  const sql = compiled.sql
  return {
    sql,
    async execute(db, values) {
      const parameters = names.map((name) => {
        if (!Object.hasOwn(values, name)) {
          throw new PreparedQueryError(`Missing value for prepared query parameter "${name}"`)
        }
        return values[name]
      })
      const result = await db.executeQuery<TRow>(CompiledQuery.raw(sql, parameters))
      return result.rows
    },
  }
}
