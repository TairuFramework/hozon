import { defineErrors } from '@sozai/error'

export const BlobErrors = defineErrors('HZ', {
  BLOB_TOO_LARGE: 'invalid',
  BLOB_ID_MISMATCH: 'invalid',
  CONTENT_TYPE_MISMATCH: 'invalid',
  CHUNK_DIGEST_MISMATCH: 'invalid',
  CHUNK_LENGTH_MISMATCH: 'invalid',
  MANIFEST_INVALID: 'invalid',
  RANGE_INVALID: 'invalid',
  BLOB_NOT_FOUND: 'notFound',
  BLOB_NOT_LOCAL: 'notFound',
  TRANSFER_NOT_FOUND: 'notFound',
  BLOB_REFERENCED: 'conflict',
  STAGING_LIMIT: 'limited',
  BLOB_WRITE_ABORTED: 'cancelled',
})
