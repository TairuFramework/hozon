import { checkInput, readJSON } from '@sozai/json'
import { getReporter } from '@sozai/log'

import type { StoredSpan } from './types.js'

const report = getReporter(['hozon', 'store-telemetry'], '@hozon/store-telemetry')

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isEvent(value: unknown): value is StoredSpan['events'][number] {
  return (
    isRecord(value) &&
    typeof value.name === 'string' &&
    typeof value.time === 'number' &&
    isRecord(value.attributes)
  )
}

function isLink(value: unknown): value is StoredSpan['links'][number] {
  return isRecord(value) && typeof value.traceID === 'string' && typeof value.spanID === 'string'
}

export function isStoredSpan(value: unknown): value is StoredSpan {
  return (
    isRecord(value) &&
    typeof value.traceID === 'string' &&
    typeof value.spanID === 'string' &&
    (value.parentSpanID === undefined || typeof value.parentSpanID === 'string') &&
    typeof value.name === 'string' &&
    typeof value.kind === 'number' &&
    typeof value.startTime === 'number' &&
    typeof value.endTime === 'number' &&
    isRecord(value.status) &&
    typeof value.status.code === 'number' &&
    (value.status.message === undefined || typeof value.status.message === 'string') &&
    isRecord(value.attributes) &&
    Array.isArray(value.events) &&
    value.events.every(isEvent) &&
    Array.isArray(value.links) &&
    value.links.every(isLink)
  )
}

export function readSpans(rows: Array<{ data: unknown }>): Array<StoredSpan> {
  const spans: Array<StoredSpan> = []
  for (const { data } of rows) {
    const span =
      typeof data === 'string'
        ? readJSON({ text: data, check: isStoredSpan })
        : checkInput(data, isStoredSpan)
    if (span.ok) spans.push(span.value)
  }
  const unreadable = rows.length - spans.length
  if (unreadable > 0) report(`Left out ${unreadable} stored spans that cannot be read`)
  return spans
}
