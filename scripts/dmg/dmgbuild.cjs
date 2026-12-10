#!/usr/bin/env node
// Stands in for electron-builder's own dmgbuild while it makes the Mac DMG
// (follow-theme.cjs sets CUSTOM_DMGBUILD_PATH to this file).
//
// Finder can't switch a DMG window's background picture between light and
// dark, but a window with no background at all it draws in the viewer's own
// appearance, labels included. electron-builder always gives a picture-less
// window its backgroundColor, so this takes that out of the settings it wrote
// and then runs the real dmgbuild on them, with the same arguments.

'use strict'

const { readFileSync, writeFileSync } = require('node:fs')
const { spawnSync } = require('node:child_process')
const Module = require('node:module')
const path = require('node:path')

// electron-builder finds (and if need be downloads) its dmgbuild in a function
// it doesn't export, so compile that module again with the function exported.
// If a later electron-builder renames it, this fails here, loudly, rather than
// quietly shipping a fixed-colour window.
function realDmgbuild() {
  const file = require.resolve('dmg-builder/out/dmgUtil.js')
  const copy = new Module(file, module)
  copy.filename = file
  copy.paths = Module._nodeModulePaths(path.dirname(file))
  copy._compile(`${readFileSync(file, 'utf8')}\nmodule.exports.__getDmgVendorPath = getDmgVendorPath\n`, file)
  // Or it would hand back this file again.
  delete process.env.CUSTOM_DMGBUILD_PATH
  return copy.exports.__getDmgVendorPath()
}

async function main() {
  const args = process.argv.slice(2)
  const settingsFile = args[args.indexOf('-s') + 1]
  const settings = JSON.parse(readFileSync(settingsFile, 'utf8'))
  if (!settings.background) {
    delete settings['background-color']
    writeFileSync(settingsFile, JSON.stringify(settings, null, 2))
  }
  const run = spawnSync(await realDmgbuild(), args, { stdio: 'inherit' })
  if (run.error) throw run.error
  process.exit(run.status ?? 1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
