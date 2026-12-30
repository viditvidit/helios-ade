const path = require("node:path")
const { getDefaultConfig } = require("expo/metro-config")

const config = getDefaultConfig(__dirname)
// The app reuses portable modules from the desktop's src/shared. Everything else stays inside this package.
config.watchFolders = [...config.watchFolders, path.resolve(__dirname, "../src/shared")]
// Packages those modules import must come from this package, not the desktop's node_modules.
config.resolver.nodeModulesPaths = [path.resolve(__dirname, "node_modules")]

module.exports = config
