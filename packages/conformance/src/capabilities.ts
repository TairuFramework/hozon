import type { ConformanceCase } from './runner.js'

export type ConformanceCapabilities = {
  singleWriter?: boolean
  concurrentReaders?: boolean
  admissionControl?: boolean
  admissionExpiry?: boolean
  nativeTransactions?: boolean
}

export function supportsCase(
  entry: ConformanceCase,
  capabilities: ConformanceCapabilities = {},
): boolean {
  return (
    [
      'singleWriter',
      'concurrentReaders',
      'admissionControl',
      'admissionExpiry',
      'nativeTransactions',
    ] as const
  ).every((capability) => {
    const required = entry.capabilities?.[capability]
    return required === undefined || required === (capabilities[capability] ?? false)
  })
}
