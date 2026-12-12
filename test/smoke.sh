#!/usr/bin/env bash
# Runs inside the gnome-backdrops-shell container: starts a headless GNOME Shell
# with two virtual monitors, checks the extension builds a spanned wallpaper, then
# restarts with one monitor and checks the wallpaper is replaced.
set -euo pipefail
UUID=gnome-backdrops@dmdamen.github.io
export HOME=/tmp/home XDG_RUNTIME_DIR=/tmp/xdg
mkdir -p "$HOME" && mkdir -m 700 -p "$XDG_RUNTIME_DIR"
EXT="$HOME/.local/share/gnome-shell/extensions/$UUID"
mkdir -p "$EXT"
cp -r /src/metadata.json /src/extension.js /src/prefs.js /src/lib /src/schemas "$EXT/"
glib-compile-schemas "$EXT/schemas"
gjs -m /src/test/make-fixtures.js "$HOME/Wallpapers/nested"

mkdir -p /run/dbus && dbus-daemon --system --fork
# Fake logind: gnome-shell refuses to start without it.
python3 -m dbusmock --template logind --system >/tmp/logind.log 2>&1 &
sleep 1

exec dbus-run-session -- bash -c '
set -euo pipefail
UUID='"$UUID"'
gs() { gsettings --schemadir "$HOME/.local/share/gnome-shell/extensions/$UUID/schemas" "$1" org.gnome.shell.extensions.gnome-backdrops "${@:2}"; }
gsettings set org.gnome.shell enabled-extensions "[\"$UUID\"]"
gsettings set org.gnome.shell disable-extension-version-validation true
gsettings set org.gnome.desktop.interface enable-animations false
gsettings set org.gnome.desktop.notifications show-banners false
gs set folder "$HOME/Wallpapers"
# No downloads: keeps the image set fixed and the test offline.
gs set sources "@as []"
FAIL=0
check() { if [ "$2" = "$3" ]; then echo "ok    $1: $2"; else echo "FAIL  $1: got [$2], want [$3]"; FAIL=1; fi; }
ev() { gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell --method org.gnome.Shell.Eval "$1" | sed -E "s/^\(true, .(.*).\)$/\1/; s/\"//g"; }
start_shell() {
  local before; before=$(gsettings get org.gnome.desktop.background picture-uri)
  gnome-shell --headless --wayland --no-x11 "$@" --unsafe-mode >>/tmp/shell.log 2>&1 &
  SHELL_PID=$!
  for i in $(seq 60); do
    kill -0 $SHELL_PID 2>/dev/null || { echo "gnome-shell died:"; tail -30 /tmp/shell.log; exit 1; }
    ev "1" >/dev/null 2>&1 && break; sleep 0.5
  done
  ev "Main.overview.hide()" >/dev/null
  # Debounce (1 s) plus compose time.
  for i in $(seq 30); do
    [ "$(gsettings get org.gnome.desktop.background picture-uri)" != "$before" ] && break; sleep 0.5
  done
  sleep 1
}
stop_shell() { kill $SHELL_PID 2>/dev/null; wait $SHELL_PID 2>/dev/null || true; }
wallpaper() { gsettings get org.gnome.desktop.background picture-uri | tr -d "'\''" | sed "s|^file://||"; }
size() { gjs -c "imports.gi.versions.GdkPixbuf=\"2.0\"; const [, w, h] = imports.gi.GdkPixbuf.Pixbuf.get_file_info(\"$1\"); print(w + \"x\" + h)"; }

echo "--- two monitors"
start_shell --virtual-monitor 1280x800 --virtual-monitor 1024x800
check state "$(gnome-extensions info "$UUID" | grep -i state | xargs)" "State: ACTIVE"
check monitors "$(ev "Main.layoutManager.monitors.length")" 2
check options "$(gsettings get org.gnome.desktop.background picture-options)" "'\''spanned'\''"
FIRST=$(wallpaper)
check "first wallpaper exists" "$(test -f "$FIRST" && echo yes)" yes
check "first wallpaper size" "$(size "$FIRST")" 2304x800
check layout "$(gs get last-layout)" "'\''1280x800+0+0@1;1024x800+1280+0@1'\''"

if [ -n "${SCREENSHOT_DIR:-}" ]; then
  shot() { gdbus call --session --dest org.gnome.Shell.Screenshot --object-path /org/gnome/Shell/Screenshot \
             --method org.gnome.Shell.Screenshot.ScreenshotArea $1 $2 $3 $4 false "$5" >/dev/null; }
  shot 0 0 2304 800 "$SCREENSHOT_DIR/desktop.png"
  # Seed the ignore list (including a missing file) so the screenshot shows the thumbnails.
  gs set ignored "[$(find "$HOME/Wallpapers" -type f | sort | head -3 | sed "s/.*/\"&\"/" | paste -sd,), \"/missing.jpg\"]"
  # Show Bing turned on with a next download time; the extension is off so nothing downloads.
  gnome-extensions disable "$UUID"; sleep 1
  gs set next-download $(( $(date +%s) + 2 * 3600 ))
  gs set sources "[\"bing\"]"
  WAYLAND_DISPLAY=wayland-0 gnome-extensions prefs "$UUID"; sleep 3
  geom=$(ev "const w = global.get_window_actors().map(a => a.meta_window).find(w => w.get_title() === \"Backdrops\"); const r = w.get_frame_rect(); [r.x, r.y, r.width, r.height].join(\" \")")
  echo "prefs geometry: $geom"
  shot $geom "$SCREENSHOT_DIR/settings.png"
  gs reset ignored
  gs set sources "@as []"
  gnome-extensions enable "$UUID"
fi
stop_shell

echo "--- one monitor"
start_shell --virtual-monitor 1280x800
SECOND=$(wallpaper)
check "wallpaper replaced" "$( [ "$SECOND" != "$FIRST" ] && echo yes)" yes
check "second wallpaper size" "$(size "$SECOND")" 1280x800
check "old wallpaper deleted" "$(test -e "$FIRST" || echo yes)" yes
check layout "$(gs get last-layout)" "'\''1280x800+0+0@1'\''"
IND="Main.panel.statusArea[\"$UUID\"]"
EXTOBJ="Main.extensionManager.lookup(\"$UUID\").stateObj"
item() { echo "$IND.menu._getMenuItems().find(i => i.label?.text?.startsWith(\"$1\"))"; }
check "panel icon" "$(ev "$IND.first_child.icon_name")" preferences-desktop-wallpaper-symbolic
check "current image in menu" "$(ev "$EXTOBJ._current._getMenuItems().map(i => i.accessible_name).join()")" "$(gs get current | sed -E "s|.*/||; s|[^a-z0-9.-]||g")"
check "timed switch hidden at interval 0" "$(ev "$(item Change).visible")" false
ev "$(item "New Backgrounds").activate(null)" >/dev/null; sleep 2
THIRD=$(wallpaper)
check "menu refresh replaced wallpaper" "$( [ "$THIRD" != "$SECOND" ] && echo yes)" yes
# 4 fixtures, shown 2 + 1 + 1: each exactly once, so a new round has started.
check "every image shown once, new round" "$(gjs -c "print(JSON.parse(new TextDecoder().decode(imports.gi.GLib.file_get_contents(\"$HOME/.local/share/$UUID/shown.json\")[1])).length)")" 0
IMG="$EXTOBJ._current._getMenuItems()[0]"
BEFORE=$(gs get current)
ev "$IMG.get_children().at(-2).emit(\"clicked\", 1)" >/dev/null; sleep 2
check "reroll button replaced image" "$( [ "$(gs get current)" != "$BEFORE" ] && echo yes)" yes
BEFORE=$(gs get current)
ev "$IMG.get_children().at(-1).emit(\"clicked\", 1)" >/dev/null; sleep 2
check "ignore button lists image" "$(gs get ignored)" "$BEFORE"
check "ignored image replaced" "$( [ "$(gs get current)" != "$BEFORE" ] && echo yes)" yes
check "menu shows cached thumbnail" "$(ev "$EXTOBJ._current._getMenuItems()[0].get_children()[1].get_theme_node().get_background_image()?.get_path().includes(\"/thumbnails/large/\")")" true
ev "$IND.menu.open(false); $IMG.get_children().at(-1).hover = true" >/dev/null; sleep 0.5
check "ignore button tooltip" "$(ev "Main.uiGroup.get_children().filter(c => c.style_class === \"dash-label\" && c.visible).map(c => c.text).join()")" "Never show this image again"
ev "$IMG.get_children().at(-1).hover = false; $IND.menu.close(false)" >/dev/null
if [ -n "${SCREENSHOT_DIR:-}" ]; then
  ev "$IND.menu.open(false)" >/dev/null; sleep 1
  shot 0 0 1280 400 "$SCREENSHOT_DIR/menu.png"
  ev "$IND.menu.close(false)" >/dev/null
fi
gs set interval 1
check "timed switch shown" "$(ev "$(item Change).visible") $(ev "$(item Change).label.text")" "true Change Every 1 Minute"
check "timed refresh scheduled" "$(ev "$EXTOBJ._controller._intervalId > 0")" true
ev "$(item Change).toggle()" >/dev/null
check "switch pauses" "$(gs get paused) $(ev "$EXTOBJ._controller._intervalId === null")" "true true"
ev "$(item Change).toggle()" >/dev/null
check "switch resumes" "$(gs get paused) $(ev "$EXTOBJ._controller._intervalId > 0")" "false true"
gnome-extensions disable "$UUID"; sleep 1
check "state after disable" "$(gnome-extensions info "$UUID" | grep -i state | xargs)" "State: INACTIVE"
check "panel icon removed" "$(ev "$IND === undefined")" true
stop_shell

echo "--- extension-related log lines"
grep -iE "backdrops|JS ERROR" /tmp/shell.log | grep -vE "dbus-daemon|dbusmock" || echo "(none)"
grep -q "JS ERROR" /tmp/shell.log && FAIL=1
exit $FAIL
'
