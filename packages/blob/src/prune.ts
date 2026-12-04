import { getBlobStore } from '@hozon/store-blob'

import { lockBlobs } from './locking.js'
import { afterCommit } from './manage.js'
import type { WriteContext } from './write.js'

export async function pruneStaging(
  ctx: WriteContext,
  olderThan: Date,
): Promise<{ removed: number; failed: number }> {
  const cutoff = olderThan.getTime()
  const store = await getBlobStore(ctx.db)
  let removed = 0
  let failed = 0

  const old: Array<string> = []
  const existing = new Set<string>()
  for await (const area of ctx.backend.listStaging?.() ?? []) {
    existing.add(area.stagingID)
    if (!isOwnedStagingID(area.stagingID)) continue
    if (area.modifiedAt.getTime() < cutoff) old.push(area.stagingID)
  }

  for (const stagingID of old) {
    try {
      if (ctx.activeWrites.has(stagingID)) continue
      const session = await store.getSessionByStagingID(stagingID)
      if (session === null) {
        if (ctx.activeWrites.has(stagingID)) continue
        await ctx.backend.abortStaging(stagingID)
        removed++
        continue
      }
      if (session.updatedAt >= cutoff) continue

      let cleanup: Promise<boolean> | undefined
      const pruned = await lockBlobs(ctx.db, [session.blobID], async (tx) => {
        const locked = await getBlobStore(tx)
        const current = await locked.getSession(session.blobID, session.owner)
        if (current === null || current.stagingID !== stagingID || current.updatedAt >= cutoff) {
          return false
        }
        await locked.deleteSession(session.blobID, session.owner)
        cleanup = afterCommit(ctx, tx, () => ctx.backend.abortStaging(stagingID))
        return true
      })
      if (!ctx.db.isTransactionBound && (await cleanup) === false) {
        failed++
        continue
      }
      if (pruned) removed++
    } catch {
      failed++
    }
  }
  let cursor: string | undefined
  do {
    const page = await store.listSessions({ limit: 500, cursor })
    for (const session of page.sessions) {
      if (
        existing.has(session.stagingID) ||
        ctx.activeWrites.has(session.stagingID) ||
        session.updatedAt >= cutoff
      )
        continue
      try {
        let cleanup: Promise<boolean> | undefined
        const pruned = await lockBlobs(ctx.db, [session.blobID], async (tx) => {
          const locked = await getBlobStore(tx)
          const current = await locked.getSession(session.blobID, session.owner)
          if (
            current === null ||
            current.stagingID !== session.stagingID ||
            current.updatedAt >= cutoff ||
            ctx.activeWrites.has(current.stagingID)
          )
            return false
          await locked.deleteSession(current.blobID, current.owner)
          cleanup = afterCommit(ctx, tx, () => ctx.backend.abortStaging(current.stagingID))
          return true
        })
        if (!ctx.db.isTransactionBound && (await cleanup) === false) failed++
        else if (pruned) removed++
      } catch {
        failed++
      }
    }
    cursor = page.nextCursor ?? undefined
  } while (cursor !== undefined)
  return { removed, failed }
}

function isOwnedStagingID(stagingID: string): boolean {
  return stagingID.startsWith('w-') || stagingID.startsWith('t-')
}
