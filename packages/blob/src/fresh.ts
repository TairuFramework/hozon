import type { BlobEntry, BlobStoreAPI } from '@hozon/store-blob'

export async function getFreshEntry(
  store: BlobStoreAPI,
  blobID: string,
): Promise<BlobEntry | null> {
  return (await store.getEntries([blobID])).get(blobID) ?? null
}
