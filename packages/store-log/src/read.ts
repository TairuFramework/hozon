import { checkInput, readJSON } from '@sozai/json'
import { getReporter } from '@sozai/log'

import type { LogLevel, StoredLog, TracedLog } from './types.js'
import { isTracedLog } from './types.js'

const LEVELS: Record<LogLevel, true> = {
  trace: true,
  debug: true,
  info: true,
  warning: true,
  error: true,
  fatal: true,
}

const report = getReporter(['hozon', 'store-log'], '@hozon/store-log')

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isStoredLog(value: unknown): value is StoredLog {
  return (
    isRecord(value) &&
    (value.traceID === undefined || typeof value.traceID === 'string') &&
    (value.spanID === undefined || typeof value.spanID === 'string') &&
    typeof value.timestamp === 'number' &&
    typeof value.level === 'string' &&
    Object.hasOwn(LEVELS, value.level) &&
    Array.isArray(value.category) &&
    value.category.every((segment) => typeof segment === 'string') &&
    typeof value.message === 'string' &&
    isRecord(value.properties)
  )
}

export function isStoredTracedLog(value: unknown): value is TracedLog {
  return isStoredLog(value) && isTracedLog(value)
}

export function readLogs<Log extends StoredLog>(
  rows: Array<{ data: unknown }>,
  check: (value: unknown) => value is Log,
): Array<Log> {
  const logs: Array<Log> = []
  for (const { data } of rows) {
    const log = typeof data === 'string' ? readJSON({ text: data, check }) : checkInput(data, check)
    if (log.ok) logs.push(log.value)
  }
  const unreadable = rows.length - logs.length
  if (unreadable > 0) report(`Left out ${unreadable} stored logs that cannot be read`)
  return logs
}
