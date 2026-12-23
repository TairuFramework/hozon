import { once } from 'node:events'
import { type AddressInfo, connect, createServer, type Socket } from 'node:net'

export type ProxyCut = {
  statement: string
  when: 'before-server' | 'after-reply' | 'never-reply' | 'fatal-reply'
  sqlState?: string
}

export type PostgresProxy = {
  url: string
  readonly waiting: boolean
  cut(params: ProxyCut): void
  stop(): Promise<void>
}

const READY_FOR_QUERY = 'Z'.charCodeAt(0)
const READY_FOR_QUERY_LENGTH = 6

function completesReply(chunk: Buffer): boolean {
  return chunk.at(-READY_FOR_QUERY_LENGTH) === READY_FOR_QUERY
}

function fatalReply(sqlState: string): Buffer {
  const fields = ['SFATAL', 'VFATAL', `C${sqlState}`, 'Mprobe', '']
  const body = Buffer.from(`${fields.join('\0')}\0`)
  const header = Buffer.from('E\0\0\0\0')
  header.writeInt32BE(body.length + 4, 1)
  return Buffer.concat([header, body])
}

export async function startPostgresProxy(serverURL: string): Promise<PostgresProxy> {
  const target = new URL(serverURL)
  const sockets = new Set<Socket>()
  let pending: ProxyCut | undefined

  const track = (socket: Socket): void => {
    sockets.add(socket)
    socket.on('error', () => {})
    socket.on('close', () => sockets.delete(socket))
  }

  const server = createServer((client) => {
    const upstream = connect(Number(target.port || 5432), target.hostname)
    track(client)
    track(upstream)
    let triggered: ProxyCut['when'] | undefined
    const drop = (): void => {
      client.destroy()
      upstream.destroy()
    }
    client.on('close', () => upstream.destroy())
    upstream.on('close', () => client.destroy())
    client.on('data', (chunk) => {
      if (pending && chunk.includes(pending.statement)) {
        const { sqlState = 'XX000' } = pending
        triggered = pending.when
        pending = undefined
        if (triggered === 'fatal-reply') {
          client.end(fatalReply(sqlState), () => upstream.destroy())
          return
        }
        if (triggered === 'before-server') {
          drop()
          return
        }
      }
      upstream.write(chunk)
    })
    upstream.on('data', (chunk: Buffer) => {
      if (triggered === 'after-reply' && completesReply(chunk)) drop()
      else if (triggered !== 'never-reply') client.write(chunk)
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')

  const url = new URL(serverURL)
  url.hostname = '127.0.0.1'
  url.port = String((server.address() as AddressInfo).port)
  return {
    url: url.toString(),
    get waiting() {
      return pending !== undefined
    },
    cut(params) {
      pending = params
    },
    async stop() {
      for (const socket of sockets) socket.destroy()
      server.close()
      await once(server, 'close')
    },
  }
}
