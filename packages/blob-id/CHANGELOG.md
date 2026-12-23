# @hozon/blob-id

## 0.2.2

### Patch Changes

- Report native SQLite and blob errors with shared categories and exact reasons. Keep existing error messages.

  Converted native SQLite errors no longer have the code `GenericFailure`. They carry an `HZ` code, and `cause` holds the original error.

## 0.2.1

### Patch Changes

- Adopt @sozai/bytes for varints, byte comparisons and concatenation.

## 0.2.0

### Minor Changes

- Breaking: blob IDs now start with the codec's multicodec code, so another hash can coexist under a new code. `blake3Codec` encodes `varint(0x1e) || varint(contentLength) || BLAKE3-256 digest` and `decode` rejects any other leading code. `BlobIDCodec` gains a required `code` field. IDs from earlier versions no longer decode.

## 0.1.0

### Minor Changes

- Initial release.
