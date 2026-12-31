import type {
  Adapter,
  ColumnTypes,
  Functions,
  NativeTransactionRef,
  WritePriority,
} from '@hozon/adapter'
import { getLogger, type Logger } from '@sozai/log'
import { type Compilable, Kysely, sql } from 'kysely'
import { MIGRATION_LOCK_ID, type Migration, Migrator } from 'kysely/migration'

import type { BatchLoader, BatchLoaderParams } from './batch-loader.js'
import { withTransactionalDDL } from './dialect.js'
import {
  HozonDBClosedError,
  InvalidTablePrefixError,
  SavepointOverlapError,
  SavepointReleasedError,
  StoreAlreadyRegisteredError,
  TransactionScopeError,
} from './errors.js'
import { LoaderRegistry } from './loader-registry.js'
import { checkStore, readAppliedMigrations } from './preflight.js'
import { compilePrepared, type PreparedQuery } from './prepared-query.js'
import {
  bindSyncProvider,
  type CompareDefinition,
  compareWrite,
  settleSyncProvider,
} from './sync.js'
import { TablePrefixPlugin } from './table-prefix.js'

export type TransactionOptions = {
  priority?: WritePriority
}

export type MigrationContext = {
  tablePrefix: string
  kind: Adapter['kind']
  types: ColumnTypes
  functions: Functions
}

export type BaseStoreContext = {
  compareWrite<T extends string>(
    table: T,
    row: Record<string, unknown>,
  ): Promise<{ changed: boolean }>
  createLoader<TKey, TValue>(params: BatchLoaderParams<TKey, TValue>): BatchLoader<TKey, TValue>
  provider: StoreProvider
  root: StoreProvider
  onClose(fn: () => Promise<void> | void): void
  preparedQuery<TDB, TRow>(
    key: string,
    build: (db: Kysely<TDB>) => Compilable<TRow>,
  ): PreparedQuery<TDB, TRow>
}

type ContextExtension = object & { [Key in keyof BaseStoreContext]?: never }

// biome-ignore lint/complexity/noBannedTypes: The default adds no context fields.
export type StoreContext<Ext extends ContextExtension = {}> = BaseStoreContext & Ext

export type ContextFactory<Ext extends ContextExtension> = (scope: {
  provider: StoreProvider
  root: StoreProvider
}) => keyof Ext & keyof BaseStoreContext extends never ? Ext : never

// biome-ignore lint/complexity/noBannedTypes: The default adds no context fields.
export type StoreDefinition<Tables, API, Ext extends ContextExtension = {}> = {
  name: string
  migrations: Record<string, Migration> | ((ctx: MigrationContext) => Record<string, Migration>)
  dependsOn?: Array<string>
  unprefixedTables?: (name: string) => boolean
  sync?: { [T in keyof Tables & string]?: CompareDefinition<Tables[T]> }
  createAPI: (db: Kysely<Tables>, adapter: Adapter, context: StoreContext<Ext>) => API
}

// biome-ignore lint/complexity/noBannedTypes: The default adds no context fields.
export type AnyStoreDefinition<Ext extends ContextExtension = {}> = Omit<
  StoreDefinition<Record<string, never>, unknown, Ext>,
  'createAPI'
> & {
  createAPI: (db: never, adapter: Adapter, context: StoreContext<Ext>) => unknown
}

export type StoreProvider<Stores extends Record<string, unknown> = Record<string, unknown>> = {
  readonly root?: StoreProvider
  readonly isTransactionBound: boolean
  readonly transactionRoot?: StoreProvider
  getStore<S extends keyof Stores & string>(name: S): Promise<Stores[S]>
  hasStore(name: string): boolean
  onCommit(fn: () => void): void
  onRollback(fn: () => void): void
  withTransaction<NestedStores extends Record<string, unknown>, R>(
    fn: (tx: StoreProvider<NestedStores>) => Promise<R>,
    options?: TransactionOptions,
  ): Promise<R>
  withScope?<NestedStores extends Record<string, unknown>, R>(
    fn: (scope: StoreProvider<NestedStores>) => Promise<R>,
  ): Promise<R>
  withSavepoint?<NestedStores extends Record<string, unknown>, R>(
    fn: (tx: StoreProvider<NestedStores>) => Promise<R>,
  ): Promise<R>
}

// biome-ignore lint/complexity/noBannedTypes: The default adds no context fields.
export type HozonDBParams<Ext extends ContextExtension = {}> = {
  adapter: Adapter
  logger?: Logger
  tablePrefix?: string
} & (keyof Ext extends never ? { context?: ContextFactory<Ext> } : { context: ContextFactory<Ext> })

type StoredDefinition<Ext extends ContextExtension> = {
  name: string
  migrations: Record<string, Migration> | ((ctx: MigrationContext) => Record<string, Migration>)
  dependsOn?: Array<string>
  unprefixedTables?: (name: string) => boolean
  sync?: Record<string, CompareDefinition<Record<string, unknown>>>
  createAPI: (
    db: Kysely<Record<string, unknown>>,
    adapter: Adapter,
    context: StoreContext<Ext>,
  ) => unknown
}

type CreateStoreAPIParams<Ext extends ContextExtension> = {
  store: StoredDefinition<Ext>
  kysely: Kysely<Record<string, unknown>>
  defaultDB: Kysely<Record<string, unknown>>
  registry: LoaderRegistry
  provider: StoreProvider
  assertActive?: () => void
}

type ScopeState = {
  savepointOpen: boolean
  settled: boolean
  savepointBound: boolean
}

type CreateScopedProviderParams = {
  scopedCommitHooks: Array<() => void>
  scopedRollbackHooks: Array<() => void>
  transactionRoot?: StoreProvider
  syncParent?: StoreProvider
  syncSavepoint?: boolean
  scopeState?: ScopeState
}

// biome-ignore lint/complexity/noBannedTypes: The default adds no context fields.
export class HozonDB<Ext extends ContextExtension = {}> implements StoreProvider {
  #context?: ContextFactory<Ext>
  #closeHooks: Array<() => Promise<void> | void> = []
  #tablePrefix: string
  #defaultPlugin: TablePrefixPlugin
  #closed = false
  #closing: Promise<void> | null = null
  #preflight: Promise<void> | null = null
  #checked = new Set<string>()
  #migrations = new Map<string, Record<string, Migration>>()
  #adapter: Adapter
  #db: Kysely<Record<string, unknown>>
  #lowPriorityDB: Kysely<Record<string, unknown>>
  #storeDB: Kysely<Record<string, unknown>>
  #storePlugins = new Map<string, TablePrefixPlugin>()
  #preparedQueries = new WeakMap<
    TablePrefixPlugin,
    Map<string, Map<string, PreparedQuery<unknown, unknown>>>
  >()
  #logger: Logger
  #migrated: Map<string, Promise<void>> = new Map()
  #loaders = new LoaderRegistry({ remember: false })
  #transactionInvalidators = new WeakMap<StoreProvider, () => void>()
  #nativeTransactions = new WeakMap<StoreProvider, NativeTransactionRef>()
  #storeAPIs: Map<string, unknown> = new Map()
  #stores: Map<string, StoredDefinition<Ext>> = new Map()

  constructor(params: HozonDBParams<Ext>) {
    this.#context = params.context
    this.#tablePrefix = params.tablePrefix ?? 'hozon'
    if (!/^[a-z][a-z0-9_]{0,30}$/.test(this.#tablePrefix)) {
      throw new InvalidTablePrefixError(this.#tablePrefix)
    }
    this.#defaultPlugin = new TablePrefixPlugin(this.#tablePrefix)
    this.#adapter = params.adapter
    this.#db = new Kysely<Record<string, unknown>>({
      dialect:
        this.#adapter.kind === 'sqlite'
          ? withTransactionalDDL(this.#adapter.dialect)
          : this.#adapter.dialect,
    })
    const lowPriorityDialect = this.#adapter.transactionDialect?.('low')
    this.#lowPriorityDB = lowPriorityDialect
      ? new Kysely({
          dialect:
            this.#adapter.kind === 'sqlite'
              ? withTransactionalDDL(lowPriorityDialect)
              : lowPriorityDialect,
        })
      : this.#db
    this.#storeDB = this.#db.withPlugin(this.#defaultPlugin)
    this.#logger = params.logger ?? getLogger(['hozon', 'db'])
  }

  get adapter(): Adapter {
    return this.#adapter
  }

  get root(): StoreProvider {
    return this
  }

  get isTransactionBound(): boolean {
    return false
  }

  get transactionRoot(): StoreProvider | undefined {
    return undefined
  }

  register<Tables, API>(store: StoreDefinition<Tables, API, Ext>): void
  register(store: AnyStoreDefinition<Ext>): void
  register(store: AnyStoreDefinition<Ext>): void {
    const existing = this.#stores.get(store.name)
    if (existing != null) {
      if (existing !== (store as unknown as StoredDefinition<Ext>)) {
        throw new StoreAlreadyRegisteredError(store.name)
      }
      return
    }
    this.#stores.set(store.name, store as unknown as StoredDefinition<Ext>)
  }

  async getStore<T>(name: string): Promise<T> {
    this.#assertOpen()
    await this.#ensurePreflight()
    await this.#ensureMigrated(name)
    this.#assertOpen()
    if (!this.#storeAPIs.has(name)) {
      const store = this.#stores.get(name)
      if (store == null) {
        throw new Error(`Store "${name}" is not registered`)
      }
      this.#storeAPIs.set(
        name,
        this.#createStoreAPI({
          store,
          kysely: this.#db,
          defaultDB: this.#storeDB,
          registry: this.#loaders,
          provider: this,
        }),
      )
    }
    return this.#storeAPIs.get(name) as T
  }

  hasStore(name: string): boolean {
    return this.#stores.has(name)
  }

  onCommit(fn: () => void): void {
    fn()
  }

  onRollback(_fn: () => void): void {}

  async withScope<Stores extends Record<string, unknown>, R>(
    fn: (scope: StoreProvider<Stores>) => Promise<R>,
  ): Promise<R> {
    this.#assertOpen()
    const registry = new LoaderRegistry({ remember: true })
    const storeAPIs = new Map<string, unknown>()
    const provider: StoreProvider<Stores> = {
      root: this,
      isTransactionBound: false,
      getStore: async <S extends keyof Stores & string>(name: S): Promise<Stores[S]> => {
        this.#assertOpen()
        await this.#ensurePreflight()
        await this.#ensureMigrated(name)
        this.#assertOpen()
        if (!storeAPIs.has(name)) {
          const store = this.#stores.get(name)
          if (store == null) throw new Error(`Store "${name}" is not registered`)
          storeAPIs.set(
            name,
            this.#createStoreAPI({
              store,
              kysely: this.#db,
              defaultDB: this.#storeDB,
              registry,
              provider,
            }),
          )
        }
        return storeAPIs.get(name) as Stores[S]
      },
      hasStore: (name) => this.hasStore(name),
      onCommit: (hook) => hook(),
      onRollback: () => {},
      withScope: async <NestedStores extends Record<string, unknown>, R>(
        nestedFn: (scope: StoreProvider<NestedStores>) => Promise<R>,
      ): Promise<R> => {
        return await nestedFn(provider as unknown as StoreProvider<NestedStores>)
      },
      withTransaction: async (nestedFn, options) => {
        return await this.#withTransaction(nestedFn, () => registry.clearAll(), options)
      },
    }
    try {
      return await fn(provider)
    } finally {
      registry.close()
    }
  }

  async withTransaction<Stores extends Record<string, unknown>, R>(
    fn: (tx: StoreProvider<Stores>) => Promise<R>,
    options?: TransactionOptions,
  ): Promise<R> {
    return await this.#withTransaction(fn, undefined, options)
  }

  invalidateTransactionLoaders(tx: StoreProvider): void {
    this.#assertOpen()
    const invalidate = this.#transactionInvalidators.get(tx)
    if (!invalidate) throw new Error('Expected an active transaction provider from this database')
    invalidate()
  }

  nativeTransaction(tx: StoreProvider): NativeTransactionRef | null {
    return this.#nativeTransactions.get(tx) ?? null
  }

  async #withTransaction<Stores extends Record<string, unknown>, R>(
    fn: (tx: StoreProvider<Stores>) => Promise<R>,
    beforeHooks?: () => void,
    options?: TransactionOptions,
  ): Promise<R> {
    const transactionContext = this.#adapter.transactionContext
    if (this.#adapter.kind === 'sqlite' && transactionContext?.active()) {
      throw new TransactionScopeError()
    }
    await this.migrate()
    this.#assertOpen()

    const commitHooks: Array<() => void> = []
    const rollbackHooks: Array<() => void> = []

    const registry = new LoaderRegistry({ remember: true })
    let active = true
    let result: R
    let savepointID = 0
    try {
      const database = options?.priority === 'low' ? this.#lowPriorityDB : this.#db
      result = await database.transaction().execute(async (trx) => {
        const nativeTransaction = this.#adapter.nativeTransactionOf
          ? await trx.getExecutor().provideConnection(async (connection) => {
              return this.#adapter.nativeTransactionOf?.(connection) ?? null
            })
          : null
        const txKysely = trx as unknown as Kysely<Record<string, unknown>>
        const txStoreDB = txKysely.withPlugin(this.#defaultPlugin)

        const createScopedProvider = ({
          scopedCommitHooks,
          scopedRollbackHooks,
          transactionRoot,
          syncParent,
          syncSavepoint = false,
          scopeState = { savepointOpen: false, settled: false, savepointBound: syncSavepoint },
        }: CreateScopedProviderParams): StoreProvider<Stores> => {
          const assertActive = () => {
            if (scopeState.settled) throw new SavepointReleasedError()
          }
          const txStoreAPIs = new Map<string, unknown>()
          const provider: StoreProvider<Stores> = {
            root: this,
            isTransactionBound: true,
            get transactionRoot() {
              return transactionRoot ?? provider
            },
            getStore: async <S extends keyof Stores & string>(name: S): Promise<Stores[S]> => {
              assertActive()
              this.#assertOpen()
              if (!txStoreAPIs.has(name)) {
                const store = this.#stores.get(name)
                if (store == null) {
                  throw new Error(`Store "${name}" is not registered`)
                }
                txStoreAPIs.set(
                  name,
                  this.#createStoreAPI({
                    store,
                    kysely: txKysely,
                    defaultDB: txStoreDB,
                    registry,
                    provider,
                    assertActive: scopeState.savepointBound ? assertActive : undefined,
                  }),
                )
              }
              return txStoreAPIs.get(name) as Stores[S]
            },
            hasStore: (name: string): boolean => {
              assertActive()
              return this.#stores.has(name)
            },
            onCommit: (hook: () => void) => {
              assertActive()
              scopedCommitHooks.push(hook)
            },
            onRollback: (hook: () => void) => {
              assertActive()
              scopedRollbackHooks.push(hook)
            },
            withScope: async <NestedStores extends Record<string, unknown>, R>(
              nestedFn: (scope: StoreProvider<NestedStores>) => Promise<R>,
            ): Promise<R> => {
              assertActive()
              return await nestedFn(provider as unknown as StoreProvider<NestedStores>)
            },
            withTransaction: async <NestedStores extends Record<string, unknown>, R>(
              nestedFn: (tx: StoreProvider<NestedStores>) => Promise<R>,
            ): Promise<R> => {
              assertActive()
              return await nestedFn(provider as unknown as StoreProvider<NestedStores>)
            },
            withSavepoint: async <NestedStores extends Record<string, unknown>, R>(
              nestedFn: (tx: StoreProvider<NestedStores>) => Promise<R>,
            ): Promise<R> => {
              assertActive()
              if (scopeState.savepointOpen) throw new SavepointOverlapError()
              scopeState.savepointOpen = true
              try {
                const name = `${this.#tablePrefix}_sp_${++savepointID}`
                const savepointCommitHooks: Array<() => void> = []
                const savepointRollbackHooks: Array<() => void> = []
                const savepointState = {
                  savepointOpen: false,
                  settled: false,
                  savepointBound: true,
                }
                const scopedProvider = createScopedProvider({
                  scopedCommitHooks: savepointCommitHooks,
                  scopedRollbackHooks: savepointRollbackHooks,
                  transactionRoot: provider.transactionRoot,
                  syncParent: provider,
                  syncSavepoint: true,
                  scopeState: savepointState,
                })
                registry.dispatchAll()
                await sql.raw(`SAVEPOINT ${name}`).execute(trx)
                try {
                  const value = await nestedFn(
                    scopedProvider as unknown as StoreProvider<NestedStores>,
                  )
                  registry.dispatchAll()
                  await sql.raw(`RELEASE SAVEPOINT ${name}`).execute(trx)
                  savepointState.settled = true
                  registry.clearAll()
                  for (const hook of savepointCommitHooks) provider.onCommit(hook)
                  for (const hook of savepointRollbackHooks) provider.onRollback(hook)
                  return value
                } catch (error) {
                  registry.dispatchAll()
                  await sql.raw(`ROLLBACK TO SAVEPOINT ${name}`).execute(trx)
                  registry.dispatchAll()
                  await sql.raw(`RELEASE SAVEPOINT ${name}`).execute(trx)
                  savepointState.settled = true
                  registry.clearAll()
                  this.#runHooks(savepointRollbackHooks, 'rollback')
                  throw error
                } finally {
                  savepointState.settled = true
                  settleSyncProvider(scopedProvider)
                }
              } finally {
                scopeState.savepointOpen = false
              }
            },
          }
          bindSyncProvider({
            provider,
            context: {
              assertActive,
              derive: () =>
                createScopedProvider({
                  scopedCommitHooks,
                  scopedRollbackHooks,
                  transactionRoot: provider.transactionRoot,
                  syncParent: provider,
                  syncSavepoint: false,
                  scopeState,
                }),
              db: txKysely,
              kind: this.#adapter.kind,
              tablePrefix: this.#tablePrefix,
              tableName: (table) => {
                const unprefixed = [...this.#stores.values()].some((store) =>
                  store.unprefixedTables?.(table),
                )
                return unprefixed ? table : `${this.#tablePrefix}_${table}`
              },
            },
            parent: syncParent,
            savepoint: syncSavepoint,
          })
          if (nativeTransaction) this.#nativeTransactions.set(provider, nativeTransaction)
          this.#transactionInvalidators.set(provider, () => {
            if (!active) throw new Error('The transaction has already settled')
            assertActive()
            registry.dispatchAll()
            registry.clearAll()
          })
          return provider
        }

        const run = async () => {
          try {
            return await fn(
              createScopedProvider({
                scopedCommitHooks: commitHooks,
                scopedRollbackHooks: rollbackHooks,
              }),
            )
          } finally {
            registry.dispatchAll()
          }
        }
        return transactionContext == null ? await run() : await transactionContext.run(run)
      })
    } catch (err) {
      active = false
      registry.close()
      this.#runHooks(rollbackHooks, 'rollback')
      throw err
    } finally {
      active = false
    }

    registry.close()
    beforeHooks?.()
    this.#runHooks(commitHooks, 'commit')
    return result
  }

  #runHooks(hooks: Array<() => void>, phase: 'commit' | 'rollback'): void {
    for (const [index, hook] of hooks.entries()) {
      try {
        hook()
      } catch (error) {
        this.#logger.error(`${phase} hook {index}/{count} failed`, {
          index,
          count: hooks.length,
          error,
        })
      }
    }
  }

  async migrate(): Promise<void> {
    this.#assertOpen()
    await this.#ensurePreflight()
    await Promise.all(Array.from(this.#stores.keys()).map((name) => this.#ensureMigrated(name)))
  }

  close(): Promise<void> {
    this.#closed = true
    this.#closing ??= this.#close()
    return this.#closing
  }

  async #close(): Promise<void> {
    await Promise.resolve()
    for (const hook of this.#closeHooks) {
      try {
        await hook()
      } catch (error) {
        this.#logger.error('close hook failed', { error })
      }
    }
    try {
      if (this.#lowPriorityDB !== this.#db) await this.#lowPriorityDB.destroy()
      await this.#db.destroy()
    } finally {
      await this.#adapter.close?.()
    }
    this.#logger.info('closed')
  }

  #assertOpen(): void {
    if (this.#closed) throw new HozonDBClosedError()
  }

  #getMigrations(store: StoredDefinition<Ext>): Record<string, Migration> {
    let migrations = this.#migrations.get(store.name)
    if (migrations == null) {
      const storeMigrations =
        typeof store.migrations === 'function'
          ? store.migrations({
              tablePrefix: this.#tablePrefix,
              kind: this.#adapter.kind,
              types: this.#adapter.types,
              functions: this.#adapter.functions,
            })
          : store.migrations
      const plugin = this.#getStorePlugin(store)
      migrations = Object.fromEntries(
        Object.entries(storeMigrations).map(([name, migration]) => {
          const down = migration.down
          return [
            name,
            {
              up: (db) => migration.up(db.withPlugin(plugin)),
              down: down && ((db) => down.call(migration, db.withPlugin(plugin))),
            } satisfies Migration,
          ]
        }),
      )
      this.#migrations.set(store.name, migrations)
    }
    return migrations
  }

  #createStoreAPI({
    store,
    kysely,
    defaultDB,
    registry,
    provider,
    assertActive,
  }: CreateStoreAPIParams<Ext>): unknown {
    const plugin = this.#getStorePlugin(store)
    const storeDB = store.unprefixedTables == null ? defaultDB : kysely.withPlugin(plugin)
    let pluginQueries = this.#preparedQueries.get(plugin)
    if (pluginQueries == null) {
      pluginQueries = new Map()
      this.#preparedQueries.set(plugin, pluginQueries)
    }
    let preparedQueries = pluginQueries.get(store.name)
    if (preparedQueries == null) {
      preparedQueries = new Map()
      pluginQueries.set(store.name, preparedQueries)
    }
    const storeQueries = preparedQueries
    const base: BaseStoreContext = {
      compareWrite: async (table, row) => {
        assertActive?.()
        return await compareWrite({ db: storeDB, table, row, definition: store.sync?.[table] })
      },
      createLoader: (params) => {
        assertActive?.()
        return registry.createLoader(params)
      },
      provider,
      root: this,
      onClose: (fn) => {
        this.#assertOpen()
        this.#closeHooks.push(fn)
      },
      preparedQuery: <TDB, TRow>(
        key: string,
        build: (db: Kysely<TDB>) => Compilable<TRow>,
      ): PreparedQuery<TDB, TRow> => {
        const cached = storeQueries.get(key)
        if (cached != null) return cached as PreparedQuery<TDB, TRow>
        const query = compilePrepared<TDB, TRow>(build(storeDB as Kysely<TDB>).compile())
        storeQueries.set(key, query as PreparedQuery<unknown, unknown>)
        return query
      },
    }
    const ext = this.#context?.({ provider, root: this })
    const context = Object.defineProperties(
      base,
      Object.getOwnPropertyDescriptors(ext ?? {}),
    ) as StoreContext<Ext>
    return store.createAPI(storeDB, this.#adapter, context)
  }

  #getStorePlugin(store: StoredDefinition<Ext>): TablePrefixPlugin {
    if (store.unprefixedTables == null) return this.#defaultPlugin
    let plugin = this.#storePlugins.get(store.name)
    if (plugin == null) {
      plugin = new TablePrefixPlugin(this.#tablePrefix, { unprefixed: store.unprefixedTables })
      this.#storePlugins.set(store.name, plugin)
    }
    return plugin
  }

  #ensurePreflight(): Promise<void> {
    if (this.#preflight == null) {
      const attempt: Promise<void> = this.#runPreflight(Array.from(this.#stores.values())).catch(
        (err) => {
          if (this.#preflight === attempt) this.#preflight = null
          throw err
        },
      )
      this.#preflight = attempt
    }
    return this.#preflight
  }

  async #runPreflight(stores: Array<StoredDefinition<Ext>>): Promise<void> {
    for (const store of stores) {
      await checkStore({
        db: this.#db,
        prefix: this.#tablePrefix,
        name: store.name,
        keys: Object.keys(this.#getMigrations(store)),
      })
      this.#checked.add(store.name)
    }
    this.#assertOpen()
    await this.#adapter.prepare?.()
  }

  async #ensureMigrated(name: string): Promise<void> {
    let pending = this.#migrated.get(name)
    if (pending == null) {
      pending = this.#runStoreMigrations(name).catch((err) => {
        this.#migrated.delete(name)
        throw err
      })
      this.#migrated.set(name, pending)
    }
    return pending
  }

  async #runStoreMigrations(name: string): Promise<void> {
    const store = this.#stores.get(name)
    if (store == null) {
      throw new Error(`Store "${name}" is not registered`)
    }
    this.#assertOpen()
    const migrations = this.#getMigrations(store)
    if (!this.#checked.has(name)) {
      await checkStore({
        db: this.#db,
        prefix: this.#tablePrefix,
        name,
        keys: Object.keys(migrations),
      })
      this.#checked.add(name)
    }
    for (const dep of store.dependsOn ?? []) {
      await this.#ensureMigrated(dep)
    }
    this.#assertOpen()

    if (Object.keys(migrations).length === 0) {
      return
    }

    const applied = await readAppliedMigrations(this.#db, this.#tablePrefix, name)
    if (applied != null && Object.keys(migrations).every((key) => applied.has(key))) {
      this.#logger.debug('store {name} migrations already applied', { name })
      return
    }

    const migrationLockTableName = `${this.#tablePrefix}_${name}_migration_lock`
    const run = (db: Kysely<Record<string, unknown>>) => {
      return new Migrator({
        db,
        provider: { getMigrations: () => Promise.resolve(migrations) },
        migrationTableName: `${this.#tablePrefix}_${name}_migration`,
        migrationLockTableName,
      }).migrateToLatest()
    }
    const migrate = () => {
      if (this.#adapter.kind !== 'postgres') return run(this.#db)

      return this.#db.connection().execute(async (db) => {
        const adapter = db.getExecutor().adapter
        const options = { lockTable: migrationLockTableName, lockRowId: MIGRATION_LOCK_ID }
        await adapter.acquireMigrationLock(db, options)
        try {
          return await run(db)
        } finally {
          await adapter.releaseMigrationLock(db, options)
        }
      })
    }
    const transactionContext = this.#adapter.transactionContext
    const result =
      transactionContext == null ? await migrate() : await transactionContext.run(migrate)
    if (result.error != null) {
      throw result.error
    }
    this.#logger.info('store {name} migrations complete', { name })
  }
}
