import type { BlobBackend } from '@hozon/blob-backend'

export type CommitStagingParams = {
  backend: BlobBackend
  stagingID: string
  blobID: string
  originalError?: unknown
}

export async function commitStaging({
  backend,
  stagingID,
  blobID,
  originalError,
}: CommitStagingParams): Promise<void> {
  try {
    await backend.commit(stagingID, blobID)
  } catch (error) {
    if (originalError !== undefined && !(await backend.has(blobID))) {
      let stream: ReadableStream<Uint8Array>
      try {
        stream = await backend.createStagingReadStream(stagingID)
      } catch {
        // biome-ignore lint/style/useErrorCause: The retry contract preserves the first database error.
        throw originalError
      }
      await stream.cancel()
    }
    throw error
  }
}
