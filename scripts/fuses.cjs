// electron-builder afterPack: closes Electron's debug doors in the packed Zsound.exe, so no other program can run its
// own code with your rights through Zsound (ELECTRON_RUN_AS_NODE, NODE_OPTIONS, --inspect), and the app only loads
// from its app.asar. The release smoke test cuts the network through ZSOUND_SMOKE instead (see electron/main.ts).
const path = require('path')
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses')

exports.default = async (context) => {
  const exe = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`)
  await flipFuses(exe, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
  })
}
