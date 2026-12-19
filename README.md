# Backdrops

**NOTE: THIS CODE IS 100% AI GENERATED**

A GNOME Shell extension that gives every monitor a new background image whenever your screen layout changes, for example when you go from one screen to three or from two screens to one.

The images come from a folder you choose. By default that is your Pictures folder.

| Two monitors, one image each | Settings | Top-bar menu |
|:---:|:---:|:---:|
| ![Desktop with two monitors](screenshots/desktop.png) | ![Settings](screenshots/settings.png) | ![Top-bar menu](screenshots/menu.png) |

## Features

- A different, randomly chosen image on each monitor, with no repeats until every image in the folder has been shown
- New images only when the layout actually changes: the number of monitors, their size, position or scale
- Notices layout changes made while you were logged out or the screen was locked
- Each image is scaled and cropped to fill its monitor (like GNOME's "Zoom" setting)
- Sharp on HiDPI screens and works with mixed scale factors
- Choose the image folder in the settings; images in its subfolders are used too
- Downloads Bing's image of the day, and optionally popular 4K wallpapers from Wallhaven, into a subfolder per source of the image folder, with thumbnails made as soon as an image arrives
- See ignored images as thumbnails in the settings and use them again, one at a time or all at once
- Optionally get new images every N minutes, even when the layout stays the same, for all monitors at once or one monitor at a time in turn
- A top-bar menu that previews the current images (click one to open it), gives one monitor a new image, puts an image on an ignore list, gets **New Backgrounds** right away, pauses or resumes the timer, and opens **Settings**
- Image loading and saving runs off the main thread, so the shell stays responsive

## Supported GNOME Versions

45, 46, 47, 48, 49, 50, 51

## Installation

### From source

1. Clone this repository into your GNOME Shell extensions directory:

   ```bash
   git clone https://github.com/dmdamen/GnomeBackdrops.git \
     ~/.local/share/gnome-shell/extensions/gnome-backdrops@dmdamen.github.io
   ```

2. Compile the GSettings schema:

   ```bash
   glib-compile-schemas ~/.local/share/gnome-shell/extensions/gnome-backdrops@dmdamen.github.io/schemas/
   ```

3. Restart GNOME Shell (log out and back in on Wayland, or press `Alt+F2` → `r` on X11).

4. Enable the extension:

   ```bash
   gnome-extensions enable gnome-backdrops@dmdamen.github.io
   ```

## Usage

1. Open the settings (`gnome-extensions prefs gnome-backdrops@dmdamen.github.io` or the Extensions app).
2. Click **Choose…** to pick the folder with your images, or keep the default Pictures folder. The undo button switches back to the default.
3. Under **Online Sources**, **Bing** is on by default. While it is on, the last eight Bing images of the day are saved to `<folder>/Bing/` every six hours and whenever you change the folder. The settings show when the next download happens; **Download Now** gets new images right away. Turn it off to stop downloading; images already saved stay where they are, so delete the folder if you don't want them used. **Wallhaven** is off by default; turned on, it saves the eight most popular safe-for-work general wallpapers of the past month (at least 4K, landscape) to `<folder>/Wallhaven/`. Wallhaven images are user uploads, so their usage rights vary.
4. Set **Change every (minutes)** to get new images on a timer, for example every 30 minutes. 0 (the default) means only when the layout changes. The timer restarts whenever new images are set. Turn on **One monitor at a time** to have each interval change only the next monitor, in turn. A layout change still gives every monitor a new image and starts the turns over at the first monitor.
5. Click the wallpaper icon in the top bar. The menu shows a preview of the image on each monitor, left to right; click one to open it in your image viewer. The refresh button next to an image gives that monitor a new image while the others keep theirs. The block button puts the image on the ignore list: it is replaced right away and never used again. Images on the ignore list are shown as thumbnails in **Settings**, where you can use them again one at a time or all at once with **Restore All**. Settings shows the 6 most recent; with more, **Show All** opens a window with all of them. **New Backgrounds** gets new images right away. When a timer is set, the **Change Every … Minutes** switch pauses or resumes it.
6. Connect or disconnect a monitor, or change the arrangement in Settings → Displays. About a second later, every monitor gets a new image.

Images in subfolders are used too. Hidden files and folders are skipped. Files that can't be loaded are skipped as well, and the next image is used instead. If the folder has no usable images, your current wallpaper stays as it is.

## How It Works

GNOME has a single desktop background for all monitors, so the extension builds one combined image:

1. It listens for `monitors-changed` from the shell's layout manager. It waits for one quiet second, because these signals come in bursts.
2. It compares the new layout with the layout of the last wallpaper it made, which is stored in GSettings. If they are the same, nothing happens.
3. It shuffles the images from your folder, putting images not shown yet first, and draws a different one into each monitor's area of an image the size of the whole desktop. Any gaps between monitors are black.
4. It saves the result to `~/.local/share/gnome-backdrops@dmdamen.github.io/wallpaper-<time>.jpg`. Then it points `org.gnome.desktop.background` (`picture-uri` and `picture-uri-dark`) at that file with `picture-options` set to `spanned`. Wallpapers it made for earlier layouts are deleted. The images shown so far are listed in `shown.json` in the same folder; once all of them have been shown, the list starts over.

Downloads go to a hidden `.tmp` file first and are only moved into place once complete, so a half-downloaded image is never used. Each new image is thumbnailed right away in the shared `~/.cache/thumbnails/large` cache, so the menu and settings never have to decode the full-size image. An image that cannot be decoded is deleted again.

Disabling the extension leaves the current wallpaper as it is.

## Development

All tooling runs inside podman containers; nothing is installed on the host.

```bash
./dev test          # unit tests (gjs)
./dev coverage      # tests + line coverage report, fails below 95%
./dev lint          # ESLint (GNOME Shell code style)
./dev mutants       # mutation testing of lib/ (Stryker); --diff for changes since HEAD
./dev check         # lint + coverage + mutants --diff: run before every commit
./dev smoke         # headless GNOME Shell with virtual monitors: 2 → 1 monitor
./dev screenshots   # regenerate the README screenshots
./dev install       # symlink into ~/.local/share/gnome-shell/extensions
./dev pack          # build the extension zip
```

The logic lives in `lib/` and was written test-first; `extension.js` and `prefs.js` only connect it to GNOME Shell.

## License

GPL-2.0-only. See [LICENSE](LICENSE).
