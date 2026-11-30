import { StatementSync } from 'node:sqlite'
import { vi } from 'vitest'

export function traceStatementExecutions(): Array<string> {
  const statements: Array<string> = []
  const { all, run, iterate } = StatementSync.prototype
  vi.spyOn(StatementSync.prototype, 'all').mockImplementation(function (
    this: StatementSync,
    ...args
  ) {
    statements.push(this.sourceSQL)
    return all.apply(this, args)
  })
  vi.spyOn(StatementSync.prototype, 'run').mockImplementation(function (
    this: StatementSync,
    ...args
  ) {
    statements.push(this.sourceSQL)
    return run.apply(this, args)
  })
  vi.spyOn(StatementSync.prototype, 'iterate').mockImplementation(function (
    this: StatementSync,
    ...args
  ) {
    statements.push(this.sourceSQL)
    return iterate.apply(this, args)
  })
  return statements
}
