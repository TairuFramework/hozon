export type BlobRange = {
  start: number
  end: number
}

export type BlobBackend = {
  createStaging(stagingID: string): Promise<WritableStream<Uint8Array>>
  writeChunk(stagingID: string, offset: number, bytes: Uint8Array): Promise<void>
  commit(stagingID: string, key: string): Promise<void>
  abortStaging(stagingID: string): Promise<void>
  createStagingReadStream(stagingID: string, range?: BlobRange): Promise<ReadableStream<Uint8Array>>
  listStaging?(): AsyncIterable<{ stagingID: string; modifiedAt: Date }>
  listKeys?(): AsyncIterable<{ key: string; modifiedAt: Date }>
  createReadStream(key: string, range?: BlobRange): Promise<ReadableStream<Uint8Array>>
  has(key: string): Promise<boolean>
  delete(key: string): Promise<void>
  getURL(key: string): Promise<string | null>
}
