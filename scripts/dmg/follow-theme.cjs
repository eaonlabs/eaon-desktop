// electron-builder's artifactBuildStarted hook (electron-builder.yml). Just
// before the Mac DMG is made, it points electron-builder at dmgbuild.cjs,
// which builds the disk image with no background, so Finder draws its window
// in the viewer's own light or dark appearance. Other artifacts are left alone.

const path = require('node:path')

exports.default = async function followTheme(event) {
  if (event.targetPresentableName === 'DMG') {
    process.env.CUSTOM_DMGBUILD_PATH = path.join(__dirname, 'dmgbuild.cjs')
  }
}
