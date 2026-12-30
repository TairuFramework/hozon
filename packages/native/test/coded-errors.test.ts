import { AdapterErrors, type NativeAdmission, type NativeSQLite } from '@hozon/adapter'
import { Kysely, sql } from 'kysely'
import { expect, test, vi } from 'vitest'

import { NativeAdapter } from '../src/index.js'

const grant = { admissionID: '1', txID: '2' }

function stub(overrides: Partial<NativeSQLite>): NativeSQLite {
  return {
    open: async () => '1',
    close: async () => {},
    beginWrite: () => ({ admissionID: '1', granted: Promise.resolve(grant) }),
    abandon: async () => {},
    commit: async () => {},
    rollback: async () => {},
    execute: async () => ({ columns: [], rows: [], changes: 0n, lastInsertRowID: 0n }),
    ...overrides,
  }
}

test.each([
  ['open', 'HOZON_ALREADY_OPEN: busy', 'HZ08', 'DATABASE_ALREADY_OPEN'],
  ['close', 'HOZON_CLOSED: closed', 'HZ10', 'DATABASE_CLOSED'],
  ['beginWrite', 'HOZON_INVALID_INPUT: invalid', 'HZ02', 'INVALID_INPUT'],
  ['granted', 'HOZON_ADMISSION_EXPIRED: expired', 'HZ08', 'ADMISSION_EXPIRED'],
  ['commit', 'HOZON_WORKER_STOPPED: stopped', 'HZ09', 'WORKER_STOPPED'],
  ['rollback', 'HOZON_INVALID_TRANSACTION: invalid', 'HZ02', 'INVALID_TRANSACTION'],
  ['execute', 'HOZON_SQLITE: SQLite: no such table: documents', 'HZ01', 'SQLITE_FAILED'],
  ['executeSync', 'HOZON_INVALID_INPUT: invalid binding', 'HZ02', 'INVALID_INPUT'],
  ['both', 'HOZON_IO: failed commit', 'HZ01', 'IO_FAILED'],
])('preserves the native error for %s', async (...[operation, message, code, reason]) => {
  const cause = new Error(message)
  const fail = async () => {
    throw cause
  }
  const sqlite = stub({})
  if (
    operation === 'open' ||
    operation === 'close' ||
    operation === 'execute' ||
    operation === 'commit' ||
    operation === 'rollback'
  )
    sqlite[operation] = fail
  if (operation === 'executeSync')
    sqlite.execute = () => {
      throw cause
    }
  if (operation === 'beginWrite')
    sqlite.beginWrite = () => {
      throw cause
    }
  if (operation === 'granted')
    sqlite.beginWrite = () => ({ admissionID: '1', granted: Promise.reject(cause) })
  if (operation === 'both') {
    sqlite.commit = fail
    sqlite.rollback = vi.fn(async () => {
      throw new Error('HOZON_CLOSED: failed rollback')
    })
  }

  const adapter = new NativeAdapter({ sqlite, database: ':memory:' })
  const db = new Kysely({ dialect: adapter.dialect })
  async function run() {
    if (operation === 'close') return adapter.close()
    if (operation === 'execute' || operation === 'executeSync' || operation === 'open')
      return sql`select 1`.execute(db)
    return db.transaction().execute(async () => {
      if (operation === 'rollback') throw new Error('abort')
    })
  }

  await expect(run()).rejects.toMatchObject({ code, message, data: { reason }, cause })
  if (operation === 'both') expect(sqlite.rollback).toHaveBeenCalled()
})

test('codes the admission timeout and the late grant', async () => {
  const pending = Promise.withResolvers<NativeAdmission>()
  const abandon = vi.fn(async () => {})
  const sqlite = stub({
    abandon,
    beginWrite: () => ({ admissionID: '3', granted: pending.promise }),
  })
  const adapter = new NativeAdapter({ sqlite, database: ':memory:', admissionTimeoutMs: 5 })
  const db = new Kysely({ dialect: adapter.dialect })
  using create = vi.spyOn(AdapterErrors, 'create')
  await expect(db.transaction().execute(async () => {})).rejects.toMatchObject({
    code: 'HZ08',
    data: { reason: 'ADMISSION_EXPIRED' },
    message: 'Native admission wait expired',
  })
  expect(abandon).toHaveBeenCalledWith('1', '3')
  const lateGrant = { ...grant, admissionID: '4' }
  pending.resolve(lateGrant)
  await vi.waitFor(() => {
    expect(abandon).toHaveBeenNthCalledWith(2, '1', lateGrant.admissionID)
    expect(create).toHaveBeenCalledWith('ADMISSION_EXPIRED', {
      message: 'Native admission wait expired after grant',
    })
  })
})

test('keeps synchronous open failures synchronous', () => {
  const cause = new Error('HOZON_INVALID_INPUT: invalid path')
  const sqlite = stub({
    open() {
      throw cause
    },
  })

  expect(() => new NativeAdapter({ sqlite, database: ':memory:' })).toThrow(
    expect.objectContaining({
      code: 'HZ02',
      data: { reason: 'INVALID_INPUT' },
      message: cause.message,
      cause,
    }),
  )
})

test('reports a writer that could not be given back on the next expired wait', async () => {
  const cause = new Error('HOZON_IO: failed rollback')
  const late = Promise.withResolvers<NativeAdmission>()
  const admissions = [
    { admissionID: '3', granted: late.promise },
    { admissionID: '4', granted: new Promise<NativeAdmission>(() => {}) },
  ]
  const abandon = vi.fn(async (_db: string, admissionID: string) => {
    if (admissionID === '3') throw cause
  })
  const sqlite = stub({
    abandon,
    beginWrite: () => admissions.shift() ?? { admissionID: '5', granted: Promise.resolve(grant) },
  })
  const adapter = new NativeAdapter({ sqlite, database: ':memory:', admissionTimeoutMs: 5 })
  const db = new Kysely({ dialect: adapter.dialect })
  const run = () => db.transaction().execute(async () => {})

  await expect(run()).rejects.toMatchObject({ reason: 'ADMISSION_EXPIRED' })
  late.resolve({ admissionID: '3', txID: '7' })
  await vi.waitFor(() => expect(abandon).toHaveBeenCalledTimes(2))
  await expect(run()).rejects.toMatchObject({
    reason: 'ADMISSION_EXPIRED',
    cause: { reason: 'IO_FAILED', cause },
  })
  await expect(run()).resolves.toBeUndefined()
})
