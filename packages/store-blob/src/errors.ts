import { CodedError } from '@sozai/error'

import { StoreBlobErrors } from './error-registry.js'

export class InvalidCursorError extends CodedError {
  constructor(options?: ErrorOptions) {
    super(
      StoreBlobErrors.params('CURSOR_INVALID', {
        message: 'Invalid cursor',
        ...(options && 'cause' in options ? { cause: options.cause } : {}),
      }),
    )
    this.name = 'InvalidCursorError'
  }
}
