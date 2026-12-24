import { fromSQLiteError } from '@hozon/adapter'

const RESULT_CODE = /^(?:(?!Error code )[^\n]*\n→ Caused by: )?Error code (\d+)(?::|$)/

export function fromExpoError(error: unknown): unknown {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'ERR_INTERNAL_SQLITE_ERROR')
    return error
  const resultCode = RESULT_CODE.exec(error.message)?.[1]
  return resultCode === undefined ? error : fromSQLiteError(error, Number(resultCode))
}
