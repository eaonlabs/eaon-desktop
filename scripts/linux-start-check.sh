#!/bin/bash
# Starts the installed Eaon the way someone at a Linux desktop would, as an
# ordinary user, and fails unless it comes up. Used by .github/workflows/linux.yml
# after installing the .pacman on Arch and the .rpm on Fedora.
#
#  - X11 (Xvfb): Eaon is still running after 25 seconds.
#  - Wayland (a headless Sway, the same family of compositor as Hyprland):
#    Eaon has put up its window. Under Wayland Chromium can hold a hidden
#    window's first frame until it is shown, so Eaon once ran there with no
#    window at all while the process looked healthy; only the window says it worked.
set -u
cd ~
fail=0

set +e
timeout 25 xvfb-run -a dbus-run-session eaon --disable-gpu < /dev/null > x11.log 2>&1
code=$?
if [ "$code" != 124 ]; then
  tail -n 40 x11.log
  echo "X11: Eaon exited early (code $code)"
  fail=1
else
  echo "X11: Eaon came up"
fi

export XDG_RUNTIME_DIR="/tmp/xdg-$(id -u)"
mkdir -p -m 700 "$XDG_RUNTIME_DIR"
WLR_BACKENDS=headless WLR_RENDERER=pixman WLR_LIBINPUT_NO_DEVICES=1 sway > sway.log 2>&1 &
compositor=$!
sleep 3
export WAYLAND_DISPLAY="$(ls "$XDG_RUNTIME_DIR" | grep -m1 -E '^wayland-[0-9]+$')"
export SWAYSOCK="$(ls "$XDG_RUNTIME_DIR"/sway-ipc.* 2> /dev/null | head -1)"
if [ -z "$WAYLAND_DISPLAY" ]; then
  tail -n 20 sway.log
  echo "Wayland: the test compositor didn't start"
  exit 1
fi
XDG_SESSION_TYPE=wayland dbus-run-session eaon < /dev/null > wayland.log 2>&1 &
app=$!
sleep 25
if swaymsg -t get_tree | grep -q '"app_id": "eaon"'; then
  echo "Wayland: Eaon's window is up"
else
  tail -n 40 wayland.log
  echo "Wayland: Eaon put up no window"
  fail=1
fi
kill "$app" "$compositor" 2> /dev/null
exit $fail
