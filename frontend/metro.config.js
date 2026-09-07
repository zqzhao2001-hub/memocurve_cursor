const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Disable native file system watching to avoid EMFILE on macOS.
// Hot reload still works — press 'r' in the terminal to manually reload.
config.watchFolders = [];
config.maxWorkers = 2;

// Use the fastest possible resolver settings
config.resolver.unstable_enablePackageExports = false;

module.exports = config;
