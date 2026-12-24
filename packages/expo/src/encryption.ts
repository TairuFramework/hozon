import type { SQLiteDatabase } from 'expo-sqlite'

import { fromExpoError } from './errors.js'

export const ENCRYPTION_KEY_LENGTH = 32

export function keyPragma(key: Uint8Array): string {
  if (!(key instanceof Uint8Array) || key.length !== ENCRYPTION_KEY_LENGTH) {
    throw new TypeError(`Encryption key must be a ${ENCRYPTION_KEY_LENGTH}-byte Uint8Array`)
  }
  const hex = Array.from(key, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `PRAGMA key = "x'${hex}'"`
}

export function applyEncryptionKey(database: SQLiteDatabase, key: Uint8Array): void {
  database.execSync(keyPragma(key))
  const version = database.getFirstSync<{ cipher_version: string }>('PRAGMA cipher_version')
  if (!version?.cipher_version) {
    throw new Error(
      'SQLCipher is not available: set `useSQLCipher: true` in the expo-sqlite config plugin',
    )
  }
  try {
    database.getFirstSync('SELECT count(*) FROM sqlite_master')
  } catch (error) {
    throw fromExpoError(error)
  }
}
