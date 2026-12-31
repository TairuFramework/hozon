# @hozon/provider

## 0.4.0

### Minor Changes

- Move to the breaking `@hozon/db` 0.6.0. Packages that depend on `@hozon/db`, directly or through another Hozon package, take a minor version with it, so that an update does not install a second copy of `@hozon/db`.

### Patch Changes

- Updated dependencies:
  - @hozon/db@0.6.0

## 0.3.2

### Patch Changes

- Depend on `@hozon/postgres` ^0.3.0. The published 0.3.1 still required ^0.2.1, so installs that also use `@hozon/postgres` 0.3 got two copies.

## 0.3.1

### Patch Changes

- Updated dependencies:
  - @hozon/adapter@0.3.0
  - @hozon/node-sqlite@0.3.0

## 0.3.0

### Minor Changes

- Throw the exported StoreAlreadyRegisteredError when a different definition object registers under an existing store name. Re-registering the same object remains a no-op. Packages depending on `@hozon/db`, directly or through another hozon package, take a minor bump with it, so a consumer updating them moves to the breaking `@hozon/db` deliberately.

### Patch Changes

- Updated dependencies:
  - @hozon/db@0.5.0

## 0.2.0

### Minor Changes

- Align with the breaking @hozon/db 0.4.0 and @hozon/adapter 0.2.0 releases.

- Updated dependencies:
  - @hozon/adapter@0.2.0
  - @hozon/db@0.4.0
  - @hozon/node-sqlite@0.2.0
  - @hozon/postgres@0.2.0

## 0.1.2

### Patch Changes

- Updated dependencies:
  - @hozon/db@0.3.0

## 0.1.1

### Patch Changes

- Updated dependencies:
  - @hozon/db@0.2.0

## 0.1.0

### Minor Changes

- Initial release.
