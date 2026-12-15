#!/bin/sh
# Installs Eaon on Linux from a terminal, in one line:
#
#   curl -fsSL https://raw.githubusercontent.com/eaonlabs/eaon-desktop/main/scripts/install.sh | sh
#
# It works out the processor (64-bit Intel/AMD, 64-bit Arm, or 32-bit Arm as
# on 32-bit Raspberry Pi OS) and the distribution, downloads the newest
# release's package for them, checks it against the SHA-512 the release
# publishes in latest-linux*.yml (what the app's own updater reads), and
# installs it with the system's package manager, so the libraries Eaon needs
# come with it:
#
#   Debian, Ubuntu, Raspberry Pi OS, Mint, Pop!_OS…   .deb with apt
#   Fedora, RHEL, Rocky, Alma, openSUSE…              .rpm with dnf, yum or zypper
#   Arch, Manjaro, EndeavourOS, Omarchy…              .pacman with pacman
#   anything else, or no sudo                         the AppImage, for this user only
#
# The AppImage goes in ~/.local/bin with a launcher in the app menu, and
# updates itself. Without FUSE it is unpacked instead (~/.local/share/eaon),
# and running this again is how it updates. Running it again reinstalls the
# newest version either way.
#
# Settings, for when the choice above isn't the one you want:
#   EAON_FORMAT=appimage|deb|rpm|pacman   install that kind of package
#   EAON_DRY_RUN=1                        say what it would do, and do nothing
#
# Needs glibc (Electron does), so not Alpine or other musl systems, and an
# ARMv7 or newer processor (Raspberry Pi 2 and later; not the Pi Zero or Pi 1).

set -eu

REPO=eaonlabs/eaon-desktop
BASE="https://github.com/$REPO/releases/latest/download"

say() { printf '  %s\n' "$*"; }
fail() {
  printf '\n  %s\n\n' "$*" >&2
  exit 1
}
has() { command -v "$1" > /dev/null 2>&1; }

# —— What this computer is ————————————————————————————————————————————————————
# (EAON_TEST_* stand in for the real answers in scripts' own tests.)

os_release="${EAON_TEST_OS_RELEASE:-/etc/os-release}"
[ -r "$os_release" ] || os_release=/usr/lib/os-release
field() { [ -r "$os_release" ] && sed -n "s/^$1=//p" "$os_release" | head -n 1 | tr -d '"' || true; }
ID="$(field ID)"
ID_LIKE="$(field ID_LIKE)"
NAME="$(field PRETTY_NAME)"
[ -n "$NAME" ] || NAME="${ID:-Linux}"

kernel="${EAON_TEST_KERNEL:-$(uname -s)}"
[ "$kernel" = Linux ] || fail "This installer is for Linux. On a Mac or Windows, get Eaon from https://github.com/$REPO/releases/latest"

machine="${EAON_TEST_MACHINE:-$(uname -m)}"
# A 64-bit kernel can run a 32-bit system (32-bit Raspberry Pi OS on a Pi 4 or 5): the system decides.
bits="${EAON_TEST_BITS:-$(getconf LONG_BIT 2> /dev/null || echo 64)}"
dpkg_arch="${EAON_TEST_DPKG_ARCH:-$(dpkg --print-architecture 2> /dev/null || true)}"

case "$machine" in
  x86_64 | amd64) arch=x64 ;;
  aarch64 | arm64) arch=arm64 ;;
  armv7l | armv8l | armhf) arch=armv7l ;;
  armv6l)
    fail "This is an ARMv6 board (a Raspberry Pi Zero or Pi 1). Eaon needs an ARMv7 processor or newer: a Raspberry Pi 2, 3, 4, 5 or Zero 2 W."
    ;;
  i386 | i486 | i586 | i686) fail "Eaon needs a 64-bit PC (or a 32-bit or 64-bit Arm board); there is no build for 32-bit Intel." ;;
  *) fail "There is no Eaon build for this processor ($machine). Eaon runs on x86_64, aarch64 and armv7l." ;;
esac
if [ "$arch" = arm64 ] && { [ "$bits" = 32 ] || [ "$dpkg_arch" = armhf ]; }; then arch=armv7l; fi

# Electron is built against glibc.
libc="${EAON_TEST_LIBC:-}"
if [ -z "$libc" ]; then
  if [ -e /etc/alpine-release ] || { has ldd && ldd --version 2>&1 | grep -qi musl; }; then libc=musl; else libc=glibc; fi
fi
[ "$libc" = musl ] && fail "$NAME uses musl, and Eaon (like every Electron app) needs glibc. Try it in a glibc container (distrobox) or on a glibc distribution."

# Which family the distribution belongs to, from its own ID and the ones it says it is like.
family=other
for id in $ID $ID_LIKE; do
  case "$id" in
    debian | ubuntu | raspbian | linuxmint | pop | elementary | zorin | kali | neon | pureos | deepin | mx) family=debian; break ;;
    fedora | rhel | centos | rocky | almalinux | ol | amzn | nobara | ultramarine) family=fedora; break ;;
    opensuse* | suse | sles) family=suse; break ;;
    arch | manjaro | endeavouros | garuda | cachyos | artix | omarchy) family=arch; break ;;
  esac
done

# Who can install system packages: root, or sudo/doas. Without them, this user's AppImage.
if [ "${EAON_TEST_ROOT:-$(id -u)}" = 0 ]; then
  SUDO=""
  can_admin=yes
elif [ "${EAON_TEST_SUDO:-}" = none ]; then
  SUDO=""
  can_admin=no
elif [ -n "${EAON_TEST_SUDO:-}" ]; then
  SUDO="$EAON_TEST_SUDO"
  can_admin=yes
elif has sudo; then
  SUDO=sudo
  can_admin=yes
elif has doas; then
  SUDO=doas
  can_admin=yes
else
  SUDO=""
  can_admin=no
fi

# The package manager each family installs with, if this system has it.
manager=""
case "$family" in
  debian) has apt-get && manager=apt ;;
  fedora)
    if has dnf; then manager=dnf; elif has yum; then manager=yum; fi
    ;;
  suse) has zypper && manager=zypper ;;
  arch) has pacman && manager=pacman ;;
esac
[ -n "${EAON_TEST_MANAGER+x}" ] && manager="$EAON_TEST_MANAGER"

# —— Which package ————————————————————————————————————————————————————————————
format="${EAON_FORMAT:-}"
if [ -z "$format" ]; then
  format=appimage
  if [ "$can_admin" = yes ]; then
    case "$manager" in
      apt) format=deb ;;
      dnf | yum | zypper) format=rpm ;;
      pacman) format=pacman ;;
    esac
  fi
fi
case "$format" in
  appimage | deb | rpm | pacman) ;;
  *) fail "EAON_FORMAT is '$format'; it can be appimage, deb, rpm or pacman." ;;
esac
# 32-bit Arm comes as an AppImage and a .deb only.
if [ "$arch" = armv7l ] && { [ "$format" = rpm ] || [ "$format" = pacman ]; }; then
  [ -n "${EAON_FORMAT:-}" ] && fail "There is no .$format for 32-bit Arm; it comes as a .deb or an AppImage."
  format=appimage
fi
if [ "$format" != appimage ] && [ "$can_admin" = no ]; then
  fail "Installing a .$format needs root, sudo or doas. Leave EAON_FORMAT unset to install the AppImage for this user."
fi

# Named as the app's updater asks for them: 32-bit Arm is "arm" to Node.
case "$arch" in
  x64) feed=latest-linux.yml ;;
  arm64) feed=latest-linux-arm64.yml ;;
  armv7l) feed=latest-linux-arm.yml ;;
esac
case "$format" in
  appimage) ending=.AppImage ;;
  deb) ending=.deb ;;
  rpm) ending=.rpm ;;
  pacman) ending=.pacman ;;
esac

# AppImages need FUSE to run in place; without it, unpacked.
fuse="${EAON_TEST_FUSE:-}"
if [ -z "$fuse" ]; then
  if [ -e /dev/fuse ] && { has fusermount3 || has fusermount; }; then fuse=yes; else fuse=no; fi
fi

# The package in a release feed, and its SHA-512. The feed lists each file as
# "- url: <name>" with its "sha512: <base64>" on a following line. Read in
# plain sh: a minimal system (openSUSE's container image, for one) has no awk.
pick() {
  printf '%s\n' "$1" | {
    url='' want=no
    while read -r one two rest; do
      if [ "$one" = - ] && [ "$two" = url: ]; then
        url="${rest%% *}"
        case "$url" in *"$ending") want=yes ;; *) want=no ;; esac
      elif [ "$one" = sha512: ] && [ "$want" = yes ] && [ -n "$url" ]; then
        printf '%s %s\n' "$url" "$two"
        break
      fi
    done
  }
}

if [ -n "${EAON_DRY_RUN:-}" ]; then
  line="system=$NAME family=$family arch=$arch format=$format manager=${manager:-none} feed=$feed sudo=${SUDO:-none} fuse=$fuse"
  if [ -n "${EAON_TEST_MANIFEST:-}" ]; then
    pair="$(pick "$(cat "$EAON_TEST_MANIFEST")")"
    line="$line package=${pair%% *} sha512=${pair#* }"
  fi
  echo "$line"
  exit 0
fi

# —— Download and check ———————————————————————————————————————————————————————
if has curl; then
  fetch() { curl -fL --retry 3 --progress-bar -o "$2" "$1"; }
  fetch_text() { curl -fsSL --retry 3 "$1"; }
elif has wget; then
  fetch() { wget -q --show-progress -O "$2" "$1"; }
  fetch_text() { wget -qO- "$1"; }
else
  fail "Installing needs curl or wget."
fi

printf '\n  \033[1mInstalling Eaon\033[0m on %s (%s)\n' "$NAME" "$arch"

manifest="$(fetch_text "$BASE/$feed")" || fail "Could not read the latest release from GitHub ($feed). Try again in a minute."
pair="$(pick "$manifest")"
file="${pair%% *}"
sha512="${pair#* }"
[ -n "$pair" ] && [ -n "$file" ] && [ -n "$sha512" ] || fail "The latest release has no $format for $arch yet. Get another kind from https://github.com/$REPO/releases/latest"
say "Package: $file"

tmp="$(mktemp -d 2> /dev/null || mktemp -d -t eaon)"
trap 'rm -rf "$tmp"' EXIT INT TERM
path="$tmp/$file"
say "Downloading…"
fetch "$BASE/$file" "$path" || fail "The download failed. Try again in a minute."

# The feed's SHA-512 is base64; compare it as hex.
want="$(printf '%s' "$sha512" | base64 -d 2> /dev/null | od -An -v -tx1 | tr -d ' \n')"
if has sha512sum; then
  got="$(sha512sum "$path" | cut -d ' ' -f 1)"
elif has shasum; then
  got="$(shasum -a 512 "$path" | cut -d ' ' -f 1)"
else
  got="$(openssl dgst -sha512 -r "$path" | cut -d ' ' -f 1)"
fi
[ -n "$want" ] && [ "$got" = "$want" ] || fail "The download doesn't match the release's checksum, so it wasn't installed. Try again."
say "Checked against the release's SHA-512"

# —— Install ——————————————————————————————————————————————————————————————————
install_appimage() {
  bin="$HOME/.local/bin"
  apps="$HOME/.local/share/applications"
  icons="$HOME/.local/share/icons/hicolor/512x512/apps"
  mkdir -p "$bin" "$apps" "$icons"
  chmod +x "$path"
  # The icon, from inside the AppImage (unpacking a file needs no FUSE).
  (cd "$tmp" && "$path" --appimage-extract eaon.png > /dev/null 2>&1 && cp -f squashfs-root/eaon.png "$icons/eaon.png") || true
  if [ "$fuse" = yes ]; then
    target="$bin/Eaon.AppImage"
    cp -f "$path" "$target"
    exec_line="$target"
    ln -sf "$target" "$bin/eaon"
    note="It updates itself."
  else
    # No FUSE: unpacked, and run from there.
    home="$HOME/.local/share/eaon"
    rm -rf "$home/app"
    mkdir -p "$home"
    (cd "$tmp" && "$path" --appimage-extract > /dev/null) || fail "Could not unpack the AppImage."
    mv "$tmp/squashfs-root" "$home/app"
    exec_line="$home/app/AppRun"
    ln -sf "$exec_line" "$bin/eaon"
    note="This system has no FUSE, so it's unpacked in $home; run this command again to update."
  fi
  cat > "$apps/eaon.desktop" << EOF
[Desktop Entry]
Name=Eaon
Comment=Every model, on your machine
Exec="$exec_line" %U
Icon=eaon
Terminal=false
Type=Application
Categories=Utility;
StartupWMClass=eaon
EOF
  has update-desktop-database && update-desktop-database "$apps" > /dev/null 2>&1 || true
  say "Installed for $(id -un 2> /dev/null || echo you) in ~/.local. $note"
  case ":$PATH:" in
    *":$bin:"*) ;;
    *) say "~/.local/bin isn't on your PATH, so open Eaon from the app menu (or run $bin/eaon)." ;;
  esac
}

case "$format" in
  deb)
    say "Installing with apt (it may ask for your password)…"
    # apt reads local packages as its own unprivileged user.
    chmod 755 "$tmp" && chmod 644 "$path"
    $SUDO apt-get install -y "$path" || fail "apt couldn't install it. The message above says why."
    ;;
  rpm)
    say "Installing with $manager (it may ask for your password)…"
    case "$manager" in
      zypper) $SUDO zypper --non-interactive install --allow-unsigned-rpm "$path" ;;
      yum) $SUDO yum install -y "$path" ;;
      *) $SUDO dnf install -y "$path" ;;
    esac || fail "$manager couldn't install it. The message above says why."
    ;;
  pacman)
    say "Installing with pacman (it may ask for your password)…"
    $SUDO pacman -U --noconfirm "$path" || fail "pacman couldn't install it. The message above says why."
    ;;
  appimage) install_appimage ;;
esac

printf '\n  \033[1mEaon is installed.\033[0m Open it from your app menu, or run: eaon\n\n'
