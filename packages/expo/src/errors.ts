import { fromSQLiteError } from '@hozon/adapter'

const RESULT_CODE = /^(?:(?!Error code )[^\n]*\n→ Caused by: )?Error code (\d+)(?::|$)/

export async function withExpoErrors<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !('code' in error) ||
      error.code !== 'ERR_INTERNAL_SQLITE_ERROR'
    )
      throw error
    const resultCode = RESULT_CODE.exec(error.message)?.[1]
    throw resultCode === undefined ? error : fromSQLiteError(error, Number(resultCode))
  }
}
