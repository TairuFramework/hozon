import { assertBatchSize, type StoreProvider, withKeyLocks } from '@hozon/db'

export const BLOB_LOCK_TABLE = 'blob_entries'

export async function withBlobLocks<R>(
  provider: StoreProvider,
  blobIDs: Array<string>,
  fn: (tx: StoreProvider) => Promise<R>,
): Promise<R> {
  assertBatchSize(blobIDs.length, 500)
  return await withKeyLocks({
    provider,
    table: BLOB_LOCK_TABLE,
    keys: blobIDs.map((id) => [id]),
    fn,
  })
}
