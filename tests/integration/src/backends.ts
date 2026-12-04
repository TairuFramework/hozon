import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Adapter } from '@hozon/adapter'
import type { ConformanceCapabilities } from '@hozon/conformance'
import { NodeSQLiteAdapter, type SQLitePragmas } from '@hozon/node-sqlite'
import { PostgresAdapter, type PostgresAdapterParams } from '@hozon/postgres'
import postgres from 'postgres'
import { inject } from 'vitest'

export type BackendName = 'node-sqlite' | 'postgres'

export type OpenOptions = {
  pragmas?: SQLitePragmas
  postgres?: PostgresAdapterParams['options']
}

export type Backend = {
  name: BackendName
  capabilities: ConformanceCapabilities
  createAdapter(options?: OpenOptions): Promise<Adapter>
  reopen(options?: OpenOptions): Promise<Adapter>
  location(): string
  reset(): Promise<void>
  cleanup(): Promise<void>
}

declare module 'vitest' {
  // biome-ignore lint/style/useConsistentTypeDefinitions: module augmentation needs an interface.
  interface ProvidedContext {
    postgresURL: string | null
  }
}

const BACKEND_NAMES: Array<BackendName> = ['node-sqlite', 'postgres']

export function selectedBackends(): Array<BackendName> {
  const value = process.env.HOZON_INTEGRATION_BACKENDS?.trim()
  if (!value) return BACKEND_NAMES
  const names = value.split(',').map((name) => name.trim())
  for (const name of names) {
    if (!BACKEND_NAMES.includes(name as BackendName)) {
      throw new Error(`Unknown HOZON_INTEGRATION_BACKENDS entry "${name}"`)
    }
  }
  return BACKEND_NAMES.filter((name) => names.includes(name))
}

export type PostgresServer = { url: string; stop(): Promise<void> }

export async function startPostgres(): Promise<PostgresServer | null> {
  const url = process.env.HOZON_POSTGRES_URL?.trim()
  if (url) return { url, stop: async () => {} }
  try {
    const { PostgreSqlContainer } = await import('@testcontainers/postgresql')
    const container = await new PostgreSqlContainer('postgres:18-alpine').start()
    return {
      url: container.getConnectionUri(),
      stop: async () => {
        await container.stop()
      },
    }
  } catch (cause) {
    if (process.env.CI === 'true') {
      throw new Error('Postgres is required when CI=true: set HOZON_POSTGRES_URL or run Docker', {
        cause,
      })
    }
    const reason = cause instanceof Error ? cause.message : String(cause)
    console.warn(
      `[integration] Postgres tests SKIPPED: HOZON_POSTGRES_URL is unset and no container could start (${reason})`,
    )
    return null
  }
}

function createNodeSQLiteBackend(): Backend {
  const directories: Array<string> = []
  const adapters: Array<NodeSQLiteAdapter> = []
  let current: string | undefined
  const open = (options: OpenOptions = {}): NodeSQLiteAdapter => {
    if (current === undefined) throw new Error('No database created yet')
    const adapter = new NodeSQLiteAdapter({ database: current, pragmas: options.pragmas })
    adapters.push(adapter)
    return adapter
  }
  return {
    name: 'node-sqlite',
    capabilities: { singleWriter: true, concurrentReaders: false },
    async createAdapter(options) {
      const directory = await mkdtemp(join(tmpdir(), 'hozon-integration-'))
      directories.push(directory)
      current = join(directory, 'hozon.db')
      return open(options)
    },
    async reopen(options) {
      return open(options)
    },
    location() {
      return current ?? fail('No database created yet')
    },
    async reset() {
      await this.cleanup()
    },
    async cleanup() {
      await Promise.all(adapters.splice(0).map((adapter) => adapter.close()))
      await Promise.all(
        directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
      )
      current = undefined
    },
  }
}

function createPostgresBackend(serverURL: string): Backend {
  const databases: Array<string> = []
  const adapters: Array<PostgresAdapter> = []
  let admin: postgres.Sql | undefined
  let current: string | undefined
  let reusable = false
  const getAdmin = (): postgres.Sql => {
    admin ??= postgres(serverURL, { max: 1, onnotice: () => {} })
    return admin
  }
  const open = (options: OpenOptions = {}): PostgresAdapter => {
    if (current === undefined) throw new Error('No database created yet')
    const adapter = new PostgresAdapter({
      url: current,
      options: { onnotice: () => {}, ...options.postgres },
    })
    adapters.push(adapter)
    return adapter
  }
  return {
    name: 'postgres',
    capabilities: { concurrentReaders: true },
    async createAdapter(options) {
      if (reusable) {
        reusable = false
        return open(options)
      }
      const name = `hozon_test_${randomUUID().replaceAll('-', '')}`
      await getAdmin().unsafe(`CREATE DATABASE "${name}"`)
      databases.push(name)
      const url = new URL(serverURL)
      url.pathname = `/${name}`
      current = url.toString()
      return open(options)
    },
    async reopen(options) {
      return open(options)
    },
    location() {
      return current ?? fail('No database created yet')
    },
    async reset() {
      reusable = false
      await Promise.all(adapters.splice(0).map((adapter) => adapter.close()))
      if (current === undefined) return
      const client = postgres(current, { max: 1, onnotice: () => {} })
      try {
        await client.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public').simple()
        reusable = true
      } finally {
        await client.end({ timeout: 5 })
      }
    },
    async cleanup() {
      reusable = false
      await Promise.all(adapters.splice(0).map((adapter) => adapter.close()))
      for (const name of databases.splice(0)) {
        await getAdmin().unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
      }
      await admin?.end({ timeout: 5 })
      admin = undefined
      current = undefined
    },
  }
}

function fail(message: string): never {
  throw new Error(message)
}

export function backends(): Array<Backend> {
  const postgresURL = inject('postgresURL')
  return selectedBackends().flatMap((name): Array<Backend> => {
    if (name === 'node-sqlite') return [createNodeSQLiteBackend()]
    return postgresURL == null ? [] : [createPostgresBackend(postgresURL)]
  })
}

export function backendsNamed(...names: Array<BackendName>): Array<Backend> {
  return backends().filter((backend) => names.includes(backend.name))
}
