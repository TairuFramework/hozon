import { CodedError } from '@sozai/error'

import { BlobIDErrors } from './error-registry.js'

export class InvalidBlobIDError extends CodedError {
  constructor(id: string, options?: ErrorOptions) {
    super(
      BlobIDErrors.params('BLOB_ID_INVALID', {
        message: `Invalid blob ID: ${JSON.stringify(id)}`,
        ...(options && 'cause' in options ? { cause: options.cause } : {}),
      }),
    )
    this.name = 'InvalidBlobIDError'
  }
}
