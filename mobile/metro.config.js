const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

/**
 * Shared TypeScript lives one level up in the web app (web/src/lib), imported as @shared/*.
 * Only files without server or DOM code are shared. A package they import (fflate) has to be in this
 * app's package.json too: builds don't install the website's packages.
 */
const SHARED = path.resolve(__dirname, "../src/lib");

const config = getDefaultConfig(__dirname);
config.watchFolders = [...(config.watchFolders ?? []), SHARED];

config.resolver.nodeModulesPaths = [path.resolve(__dirname, "node_modules")];

const resolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const target = moduleName.startsWith("@shared/") ? path.join(SHARED, moduleName.slice("@shared/".length)) : moduleName;
  return (resolveRequest ?? context.resolveRequest)(context, target, platform);
};

module.exports = config;
