import {
  type CompiledQuery,
  createQueryId,
  type Kysely,
  type OperationNode,
  type QueryResult,
  RawNode,
  ValueNode,
} from 'kysely'

import { PreparedQueryError } from './errors.js'

export type PreparedQuery<TDB, TRow> = {
  sql: string
  execute(db: Kysely<TDB>, values: Record<string, unknown>): Promise<Array<TRow>>
  executeQuery(db: Kysely<TDB>, values: Record<string, unknown>): Promise<QueryResult<TRow>>
}

const PARAM_NAME = Symbol.for('@hozon/db/param')

type Placeholder = { [PARAM_NAME]: string }

function isPlaceholder(value: unknown): value is Placeholder {
  return (
    typeof value === 'object' &&
    value !== null &&
    PARAM_NAME in value &&
    typeof value[PARAM_NAME] === 'string'
  )
}

function isOperationNode(value: unknown): value is OperationNode {
  return (
    typeof value === 'object' && value !== null && 'kind' in value && typeof value.kind === 'string'
  )
}

export function param<T>(name: string): T {
  const placeholder: Placeholder = { [PARAM_NAME]: name }
  return Object.freeze(placeholder) as T
}

function isStructuralValue(value: unknown): boolean {
  return value === null || typeof value === 'boolean'
}

function assertNoInlineValues(node: OperationNode): void {
  if (ValueNode.is(node)) {
    if (node.immediate === true && !isStructuralValue(node.value)) {
      throw new PreparedQueryError(
        `Prepared query has an inline value ${JSON.stringify(node.value)}, use param() instead`,
      )
    }
    return
  }
  if (RawNode.is(node) && node.sqlFragments.some((fragment) => fragment !== '')) {
    throw new PreparedQueryError(
      'Prepared query has raw SQL text, which may hold values; use the query builder and param()',
    )
  }
  for (const child of Object.values(node)) {
    if (Array.isArray(child)) {
      for (const item of child) if (isOperationNode(item)) assertNoInlineValues(item)
    } else if (isOperationNode(child)) {
      assertNoInlineValues(child)
    }
  }
}

export function compilePrepared<TDB, TRow>(
  compiled: CompiledQuery<TRow>,
): PreparedQuery<TDB, TRow> {
  assertNoInlineValues(compiled.query)
  const names = compiled.parameters.map((parameter, index) => {
    if (!isPlaceholder(parameter)) {
      throw new PreparedQueryError(
        `Prepared query parameter ${index + 1} is a literal value, use param() instead`,
      )
    }
    return parameter[PARAM_NAME]
  })
  const { query, sql } = compiled
  async function executeQuery(
    db: Kysely<TDB>,
    values: Record<string, unknown>,
  ): Promise<QueryResult<TRow>> {
    const parameters = names.map((name) => {
      if (!Object.hasOwn(values, name)) {
        throw new PreparedQueryError(`Missing value for prepared query parameter "${name}"`)
      }
      return values[name]
    })
    return await db.executeQuery<TRow>({ query, queryId: createQueryId(), sql, parameters })
  }
  return {
    sql,
    executeQuery,
    async execute(db, values) {
      const result = await executeQuery(db, values)
      return result.rows
    },
  }
}
