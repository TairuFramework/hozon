import { fromSQLiteError } from '@hozon/adapter'

export function withSQLiteErrors<T>(run: () => T): T {
  try {
    return run()
  } catch (error) {
    throw error instanceof Error &&
      'code' in error &&
      error.code === 'ERR_SQLITE_ERROR' &&
      'errcode' in error &&
      typeof error.errcode === 'number'
      ? fromSQLiteError(error, error.errcode)
      : error
  }
}
