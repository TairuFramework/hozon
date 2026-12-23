import { expect, test } from 'vitest'

import {
  BlobErrors,
  BlobIDMismatchError,
  BlobNotFoundError,
  BlobNotLocalError,
  BlobReferencedError,
  BlobTooLargeError,
  BlobWriteAbortedError,
  ChunkDigestMismatchError,
  ChunkLengthError,
  ContentTypeMismatchError,
  InvalidManifestError,
  InvalidRangeError,
  StagingLimitError,
  TransferNotFoundError,
} from '../src/index.js'

const cause = new Error('read failed')

type ErrorCase = Record<string, unknown> & { reason: keyof typeof BlobErrors.definitions }

test.each([
  {
    error: new BlobTooLargeError(12, { cause }),
    name: 'BlobTooLargeError',
    message: 'Blob exceeds the size limit of 12 bytes',
    cause,
    parent: Error,
    code: 'HZ02',
    reason: 'BLOB_TOO_LARGE',
  },
  {
    error: new BlobIDMismatchError({ expected: 'a', actual: 'b' }, { cause }),
    name: 'BlobIDMismatchError',
    message: 'Blob ID mismatch: expected a, got b',
    cause,
    parent: Error,
    code: 'HZ02',
    reason: 'BLOB_ID_MISMATCH',
  },
  {
    error: new ContentTypeMismatchError({ expected: 'text/plain', actual: 'image/png' }, { cause }),
    name: 'ContentTypeMismatchError',
    message: 'Content type mismatch: expected "text/plain", got "image/png"',
    cause,
    parent: Error,
    code: 'HZ02',
    reason: 'CONTENT_TYPE_MISMATCH',
  },
  {
    error: new ChunkDigestMismatchError({ id: 'a', index: 2 }, { cause }),
    name: 'ChunkDigestMismatchError',
    message: 'Chunk 2 of blob a does not match its manifest digest',
    cause,
    parent: Error,
    code: 'HZ02',
    reason: 'CHUNK_DIGEST_MISMATCH',
  },
  {
    error: new ChunkLengthError({ id: 'a', index: 2, expected: 3, actual: 1 }, { cause }),
    name: 'ChunkLengthError',
    message: 'Chunk 2 of blob a must be 3 bytes, got 1',
    cause,
    parent: Error,
    code: 'HZ02',
    reason: 'CHUNK_LENGTH_MISMATCH',
  },
  {
    error: new InvalidManifestError('empty', { cause }),
    name: 'InvalidManifestError',
    message: 'Invalid manifest: empty',
    cause,
    parent: Error,
    code: 'HZ02',
    reason: 'MANIFEST_INVALID',
  },
  {
    error: new InvalidRangeError('negative', { cause }),
    name: 'InvalidRangeError',
    message: 'Invalid range: negative',
    cause,
    parent: Error,
    code: 'HZ02',
    reason: 'RANGE_INVALID',
  },
  {
    error: new BlobNotFoundError('a', { cause }),
    name: 'BlobNotFoundError',
    message: 'Blob not found: a',
    cause,
    parent: Error,
    code: 'HZ05',
    reason: 'BLOB_NOT_FOUND',
  },
  {
    error: new BlobNotLocalError({ id: 'a', state: 'remote' }),
    name: 'BlobNotLocalError',
    message: 'Blob not found: a',
    cause: undefined,
    parent: BlobNotFoundError,
    fields: { state: 'remote' },
    code: 'HZ05',
    reason: 'BLOB_NOT_LOCAL',
  },
  {
    error: new TransferNotFoundError({ id: 'a', owner: 'alice', blobState: 'remote-only' }),
    name: 'TransferNotFoundError',
    message: 'Blob not found: a',
    cause: undefined,
    parent: BlobNotFoundError,
    fields: { owner: 'alice', blobState: 'remote-only' },
    code: 'HZ05',
    reason: 'TRANSFER_NOT_FOUND',
  },
  {
    error: new BlobReferencedError('a'),
    name: 'BlobReferencedError',
    message: 'Blob is referenced: a',
    cause: undefined,
    parent: Error,
    code: 'HZ06',
    reason: 'BLOB_REFERENCED',
  },
  {
    error: new StagingLimitError(),
    name: 'StagingLimitError',
    message: 'Staging byte limit exceeded',
    cause: undefined,
    parent: Error,
    code: 'HZ07',
    reason: 'STAGING_LIMIT',
  },
  {
    error: new BlobWriteAbortedError(undefined, { cause }),
    name: 'BlobWriteAbortedError',
    message: 'Blob write aborted',
    cause,
    parent: Error,
    code: 'HZ10',
    reason: 'BLOB_WRITE_ABORTED',
  },
] satisfies Array<ErrorCase>)('$name', (row) => {
  expect(BlobErrors.is(row.error, row.reason)).toBe(true)
  expect(row.error.name).toBe(row.name)
  expect(row.error.message).toBe(row.message)
  expect(row.error.cause).toBe(row.cause)
  expect(row.error).toBeInstanceOf(row.parent)
  if (row.fields) expect(row.error).toMatchObject(row.fields)
  expect(row.error.code).toBe(row.code)
  expect(row.error.reason).toBe(row.reason)
  expect(row.error.data).toStrictEqual({ reason: row.reason })
})
