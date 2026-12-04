'use strict'

const path = require('node:path')

const EMPTY_MODULE = path.join(__dirname, 'empty.cjs')
const FILE_MIGRATION_PROVIDER = /(^|\/)file-migration-provider(\.js)?$/
const KYSELY_SEGMENT = `${path.sep}kysely${path.sep}`

function withHozonMetroConfig(config) {
  config.resolver = config.resolver ?? {}
  const previous = config.resolver.resolveRequest
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    if (
      context.originModulePath.includes(KYSELY_SEGMENT) &&
      FILE_MIGRATION_PROVIDER.test(moduleName)
    ) {
      return { type: 'sourceFile', filePath: EMPTY_MODULE }
    }
    return previous
      ? previous(context, moduleName, platform)
      : context.resolveRequest(context, moduleName, platform)
  }
  return config
}

module.exports = { withHozonMetroConfig }
