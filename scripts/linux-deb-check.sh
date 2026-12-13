#!/bin/bash
# Installs Eaon's .deb the way someone on Debian or Raspberry Pi OS would, with
# apt, so its dependencies have to come from the distribution's own archive;
# checks that the parts compiled per processor are built for this one and
# run; then starts Eaon as an ordinary user. Used by .github/workflows/linux.yml
# in Debian 12 and 13 containers, the releases Raspberry Pi OS is built on:
# arm64 natively, and 32-bit Arm (armv7l) under emulation.
#
#   linux-deb-check.sh <x64|arm64|armv7l> [required|try]
#
# Run as root from the folder holding pkg/ (the .deb) and scripts/. "try"
# starts Eaon but doesn't fail on it: Chromium under user-mode emulation is
# too slow and too unlike a real board to be a verdict.
set -euo pipefail
arch="$1"
start="${2:-required}"
export DEBIAN_FRONTEND=noninteractive

apt-get update -qq
# The package alone first: everything it needs must resolve from Debian.
apt-get install -y -qq ./pkg/*.deb > /dev/null
echo "Installed $(dpkg-query -W -f='${Package} ${Version} ${Architecture}' eaon-desktop) on $(. /etc/os-release && echo "$PRETTY_NAME")"
apt-get install -y -qq nodejs file xvfb xauth sway dbus procps > /dev/null

case "$arch" in
  x64) want='x86-64' ;;
  arm64) want='ARM aarch64' ;;
  armv7l) want='ARM, EABI5' ;;
  *) echo "unknown arch $arch" >&2; exit 2 ;;
esac
built_for() {
  local kind
  kind="$(file -L "$1")"
  if ! grep -q "$want" <<< "$kind"; then
    echo "$1 isn't built for $arch: $kind"
    exit 1
  fi
  echo "ok  ${1#/opt/Eaon/} is built for $arch"
}

app=/opt/Eaon
built_for "$app/eaon"
pty="$app/resources/app.asar.unpacked/node_modules/node-pty"
built_for "$pty/build/Release/pty.node"
node -e "require('$pty'); console.log('ok  node-pty loads (Node ' + process.version + ')')"
for tool in llama/linux-$arch/llama-server whisper/linux-$arch/whisper-server; do
  path="$app/resources/$tool"
  if [ -x "$path" ]; then
    built_for "$path"
    "$path" --help > /dev/null 2>&1 || { echo "$tool doesn't run here"; exit 1; }
    echo "ok  $tool runs"
  else
    echo "::warning::$tool isn't in this build: local models or dictation won't be available on $arch"
  fi
done

id tester > /dev/null 2>&1 || useradd -m tester
if [ "$start" = required ]; then
  su tester -c "$(pwd)/scripts/linux-start-check.sh"
else
  set +e
  su tester -c 'cd ~ && timeout 180 xvfb-run -a dbus-run-session eaon --disable-gpu < /dev/null > start.log 2>&1'
  code=$?
  set -e
  if [ "$code" = 124 ]; then
    echo "ok  Eaon came up under emulation"
  else
    tail -n 30 ~tester/start.log || true
    echo "::warning::Eaon didn't come up under emulation (code $code). That's not a verdict on a real board."
  fi
fi
