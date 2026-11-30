import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { type WrappedDatabase, wrapDatabase } from '../src/database.js'

const LARGE_ROW_ID = 9_007_199_254_740_993n

describe('wrapDatabase run metadata', () => {
  let database: WrappedDatabase | undefined

  afterEach(() => {
    database?.close()
    database = undefined
  })

  test('returns row IDs beyond the safe integer range as bigint and keeps the connection usable', () => {
    database = wrapDatabase(new DatabaseSync(':memory:'))
    database.prepare('CREATE TABLE changes (seq INTEGER PRIMARY KEY AUTOINCREMENT)').run([])

    const inserted = database.prepare('INSERT INTO changes (seq) VALUES (?)').run([LARGE_ROW_ID])
    expect(inserted).toEqual({ changes: 1, lastInsertRowid: LARGE_ROW_ID })

    // The connection's last-insert row ID stays large for every later statement.
    expect(database.prepare('BEGIN').run([]).lastInsertRowid).toBe(LARGE_ROW_ID)
    const next = database.prepare('INSERT INTO changes DEFAULT VALUES').run([])
    expect(next).toEqual({ changes: 1, lastInsertRowid: LARGE_ROW_ID + 1n })
    database.prepare('COMMIT').run([])

    const rows = database
      .prepare('SELECT CAST(seq AS TEXT) AS seq FROM changes ORDER BY seq')
      .all([])
    expect(rows).toEqual([{ seq: String(LARGE_ROW_ID) }, { seq: String(LARGE_ROW_ID + 1n) }])
  })

  test('keeps safe row IDs and change counts as numbers', () => {
    database = wrapDatabase(new DatabaseSync(':memory:'))
    database.prepare('CREATE TABLE items (id INTEGER PRIMARY KEY, label TEXT)').run([])

    expect(database.prepare('INSERT INTO items (label) VALUES (?)').run(['a'])).toEqual({
      changes: 1,
      lastInsertRowid: 1,
    })
    expect(database.prepare("UPDATE items SET label = 'b'").run([])).toEqual({
      changes: 1,
      lastInsertRowid: 1,
    })
  })

  test('reads integer columns as numbers after a large-metadata run', () => {
    database = wrapDatabase(new DatabaseSync(':memory:'))
    database.prepare('CREATE TABLE items (id INTEGER PRIMARY KEY, count INTEGER)').run([])
    database.prepare('INSERT INTO items (id, count) VALUES (?, ?)').run([LARGE_ROW_ID, 3])

    expect(database.prepare('SELECT count FROM items').all([])).toEqual([{ count: 3 }])
  })
})

describe('wrapDatabase statement cache', () => {
  let database: WrappedDatabase | undefined

  afterEach(() => {
    database?.close()
    database = undefined
    vi.restoreAllMocks()
  })

  test('reuses one prepared statement per SQL for all and run', () => {
    database = wrapDatabase(new DatabaseSync(':memory:'))
    const prepare = vi.spyOn(DatabaseSync.prototype, 'prepare')
    const sql = 'SELECT ? AS value'

    for (const value of [1, 2, 3]) {
      expect(database.prepare(sql).all([value])).toEqual([{ value }])
    }
    expect(database.prepare(sql).run([4]).changes).toBe(0)
    expect(database.prepare(sql).all([5])).toEqual([{ value: 5 }])
    expect(prepare).toHaveBeenCalledTimes(1)
  })

  test('keeps metadata exact for big row IDs on a cached statement', () => {
    database = wrapDatabase(new DatabaseSync(':memory:'))
    database.prepare('CREATE TABLE items (id INTEGER PRIMARY KEY)').run([])
    const sql = 'SELECT 3 AS count'
    expect(database.prepare(sql).all([])).toEqual([{ count: 3 }])
    database.prepare('INSERT INTO items (id) VALUES (?)').run([LARGE_ROW_ID])

    for (let index = 0; index < 2; index++) {
      expect(database.prepare(sql).run([])).toEqual({
        changes: 1,
        lastInsertRowid: LARGE_ROW_ID,
      })
      expect(database.prepare(sql).all([])).toEqual([{ count: 3 }])
    }
  })

  test('does not disturb an open iterator', () => {
    database = wrapDatabase(new DatabaseSync(':memory:'))
    const sql = 'SELECT 1 AS value UNION ALL SELECT 2 UNION ALL SELECT 3'
    const statement = database.prepare(sql)
    const iterator = statement.iterate([])
    expect(iterator.next().value).toEqual({ value: 1 })
    expect(statement.all([])).toEqual([{ value: 1 }, { value: 2 }, { value: 3 }])
    expect(Array.from(iterator)).toEqual([{ value: 2 }, { value: 3 }])
  })

  test('resets bigint reads after a failed run and reuses the statement', () => {
    const connection = wrapDatabase(new DatabaseSync(':memory:'))
    database = connection
    connection.prepare('CREATE TABLE items (id INTEGER PRIMARY KEY, count INTEGER)').run([])
    const prepare = vi.spyOn(DatabaseSync.prototype, 'prepare')
    const sql = 'INSERT INTO items (id, count) VALUES (?, ?) RETURNING count'

    expect(connection.prepare(sql).run([LARGE_ROW_ID, 3])).toEqual({
      changes: 1,
      lastInsertRowid: LARGE_ROW_ID,
    })
    expect(() => connection.prepare(sql).run([LARGE_ROW_ID, 4])).toThrow(/UNIQUE constraint/)
    expect(connection.prepare(sql).all([LARGE_ROW_ID + 1n, 5])).toEqual([{ count: 5 }])
    expect(connection.prepare(sql).run([LARGE_ROW_ID + 2n, 6])).toEqual({
      changes: 1,
      lastInsertRowid: LARGE_ROW_ID + 2n,
    })
    expect(connection.prepare(sql).all([LARGE_ROW_ID + 3n, 7])).toEqual([{ count: 7 }])
    expect(prepare).toHaveBeenCalledTimes(1)
  })

  test.each(['all', 'run'] as const)('defers invalid SQL errors until the first %s', (method) => {
    const connection = wrapDatabase(new DatabaseSync(':memory:'))
    database = connection
    const sql = 'SELECT FROM'

    expect(() => connection.prepare(sql)).not.toThrow()
    const statement = connection.prepare(sql)
    expect(() => statement[method]([])).toThrow(/syntax error/)
  })

  test('keeps cached reads and an interleaved iterator independent', () => {
    database = wrapDatabase(new DatabaseSync(':memory:'))
    const sql = 'SELECT 1 AS value UNION ALL SELECT 2 UNION ALL SELECT 3'
    const statement = database.prepare(sql)

    expect(statement.all([])).toEqual([{ value: 1 }, { value: 2 }, { value: 3 }])
    expect(statement.reader).toBe(true)
    const iterator = statement.iterate([])
    expect(iterator.next().value).toEqual({ value: 1 })
    expect(statement.all([])).toEqual([{ value: 1 }, { value: 2 }, { value: 3 }])
    expect(Array.from(iterator)).toEqual([{ value: 2 }, { value: 3 }])
  })

  test('keeps iterator statements out of the cache', () => {
    database = wrapDatabase(new DatabaseSync(':memory:'))
    const prepare = vi.spyOn(DatabaseSync.prototype, 'prepare')
    const sql = 'SELECT 1 AS value'

    expect(Array.from(database.prepare(sql).iterate([]))).toEqual([{ value: 1 }])
    expect(database.prepare(sql).all([])).toEqual([{ value: 1 }])
    expect(Array.from(database.prepare(sql).iterate([]))).toEqual([{ value: 1 }])
    expect(database.prepare(sql).all([])).toEqual([{ value: 1 }])
    expect(prepare).toHaveBeenCalledTimes(3)
  })

  test('evicts beyond 256 distinct statements', () => {
    database = wrapDatabase(new DatabaseSync(':memory:'))
    const prepare = vi.spyOn(DatabaseSync.prototype, 'prepare')

    for (let value = 0; value < 257; value++) {
      expect(database.prepare(`SELECT ${value} AS value`).all([])).toEqual([{ value }])
    }
    expect(database.prepare('SELECT 0 AS value').all([])).toEqual([{ value: 0 }])
    expect(prepare).toHaveBeenCalledTimes(258)
    expect(database.prepare('SELECT 256 AS value').all([])).toEqual([{ value: 256 }])
    expect(prepare).toHaveBeenCalledTimes(258)
  })

  test('refreshes the least recently used statement on a hit', () => {
    database = wrapDatabase(new DatabaseSync(':memory:'))
    const prepare = vi.spyOn(DatabaseSync.prototype, 'prepare')

    for (let value = 0; value < 256; value++) {
      database.prepare(`SELECT ${value} AS value`).all([])
    }
    database.prepare('SELECT 0 AS value').all([])
    database.prepare('SELECT 256 AS value').all([])
    database.prepare('SELECT 0 AS value').all([])
    expect(prepare).toHaveBeenCalledTimes(257)
    database.prepare('SELECT 1 AS value').all([])
    expect(prepare).toHaveBeenCalledTimes(258)
  })

  test('keeps cached statements local to each wrapped database', () => {
    database = wrapDatabase(new DatabaseSync(':memory:'))
    const other = wrapDatabase(new DatabaseSync(':memory:'))
    const prepare = vi.spyOn(DatabaseSync.prototype, 'prepare')
    try {
      for (const connection of [database, other]) {
        connection.prepare('CREATE TABLE items (value INTEGER)').run([])
      }
      database.prepare('INSERT INTO items VALUES (?)').run([1])
      other.prepare('INSERT INTO items VALUES (?)').run([2])
      for (let index = 0; index < 2; index++) {
        expect(database.prepare('SELECT value FROM items').all([])).toEqual([{ value: 1 }])
        expect(other.prepare('SELECT value FROM items').all([])).toEqual([{ value: 2 }])
      }
      expect(prepare).toHaveBeenCalledTimes(6)
    } finally {
      other.close()
    }
  })
})
