import { once } from 'node:events'
import { type AddressInfo, createServer, type Socket } from 'node:net'
import { AdapterErrors } from '@hozon/adapter'
import { Kysely, sql } from 'kysely'
import { expect, onTestFinished, test } from 'vitest'

import { PostgresAdapter, type PostgresAdapterParams } from '../src/index.js'

async function listen(onConnection: (socket: Socket) => void) {
  const sockets = new Set<Socket>()
  const server = createServer((socket) => {
    sockets.add(socket)
    socket.on('error', () => {})
    onConnection(socket)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const stop = async (): Promise<void> => {
    if (!server.listening) return
    for (const socket of sockets) socket.destroy()
    server.close()
    await once(server, 'close')
  }
  onTestFinished(stop)
  const { port } = server.address() as AddressInfo
  return { url: `postgres://user:pass@127.0.0.1:${port}/db`, stop }
}

function open(url: string, options?: PostgresAdapterParams['options']) {
  const adapter = new PostgresAdapter({ url, options })
  onTestFinished(() => adapter.close())
  return { adapter, db: new Kysely<unknown>({ dialect: adapter.dialect }) }
}

async function expectNotRun(db: Kysely<unknown>, driverCode: string): Promise<void> {
  const runs = [
    () => sql`select 1`.execute(db),
    () => db.transaction().execute((trx) => sql`select 1`.execute(trx)),
  ]
  for (const run of runs) {
    const error = await run().then(
      () => expect.fail('Expected a rejection'),
      (cause: unknown) => cause,
    )
    expect(AdapterErrors.isDirect(error, 'CONNECTION_FAILED')).toBe(true)
    expect(error).toMatchObject({ code: 'HZ08', cause: { code: driverCode } })
  }
}

test('a refused connection did not run the statement', async () => {
  const { url, stop } = await listen(() => {})
  await stop()
  await expectNotRun(open(url).db, 'ECONNREFUSED')
})

test('a connection closed before it is ready did not run the statement', async () => {
  const { url } = await listen((socket) => socket.destroy())
  const { db } = open(url, { connect_timeout: 0.1, backoff: 0.01 })
  const error = await sql`select 1`.execute(db).catch((cause: unknown) => cause)
  expect(AdapterErrors.isDirect(error, 'CONNECTION_FAILED')).toBe(true)
})

test('a server that never answers did not run the statement', async () => {
  const { url } = await listen(() => {})
  await expectNotRun(open(url, { connect_timeout: 0.05 }).db, 'CONNECT_TIMEOUT')
})

test('a closed adapter did not run the statement', async () => {
  const { adapter, db } = open('postgres://user:pass@127.0.0.1:1/db')
  await adapter.close()
  await expectNotRun(db, 'CONNECTION_ENDED')
})
