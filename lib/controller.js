// Watches the monitor layout and, when it differs from the last one we made a
// wallpaper for, builds a new spanned wallpaper with a fresh image per monitor.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {signature, canvasPlan} from './layout.js';
import {resolveFolder} from './folder.js';
import {listImages} from './scanner.js';
import {compose} from './composer.js';
import {shuffle} from './picker.js';

// Monitor changes arrive in bursts while displays are reconfigured.
const DEBOUNCE_MS = 1000;
const WALLPAPER = /^wallpaper-\d+\.jpg$/;

export const glibTimer = {
    add: (ms, fn) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        fn();
        return GLib.SOURCE_REMOVE;
    }),
    remove: id => GLib.source_remove(id),
};

export class Controller {
    /**
     * @param {object} deps
     * @param {() => object[]} deps.monitors current monitors (Main.layoutManager.monitors)
     * @param {Gio.Settings} deps.settings extension settings
     * @param {Gio.Settings} deps.background org.gnome.desktop.background
     * @param {string} deps.dataDir where generated wallpapers are stored
     */
    constructor({monitors, settings, background, dataDir, timer = glibTimer, now = Date.now,
        logger = console, listImages: list = listImages, compose: comp = compose, shuffle: shuf = shuffle}) {
        Object.assign(this, {monitors, settings, background, dataDir, timer, now, logger,
            listImages: list, compose: comp, shuffle: shuf});
        this._timeoutId = null;
        this._cancellable = null;
    }

    start() {
        this.monitorsChanged();
    }

    monitorsChanged() {
        if (this._timeoutId)
            this.timer.remove(this._timeoutId);
        this._timeoutId = this.timer.add(DEBOUNCE_MS, () => {
            this._timeoutId = null;
            return this._check();
        });
    }

    stop() {
        if (this._timeoutId)
            this.timer.remove(this._timeoutId);
        this._timeoutId = null;
        this._cancellable?.cancel();
        this._cancellable = null;
    }

    async _check() {
        // Whatever is running was for an older layout.
        this._cancellable?.cancel();
        const cancellable = this._cancellable = new Gio.Cancellable();
        const monitors = this.monitors();
        const sig = signature(monitors);
        if (monitors.length === 0 || sig === this.settings.get_string('last-layout'))
            return;
        try {
            const folder = resolveFolder(this.settings.get_string('folder'));
            const files = await this.listImages(folder, this.settings.get_boolean('recursive'), cancellable);
            if (files.length === 0) {
                this.logger.warn(`Backdrops: No images found in ${folder}`);
                return;
            }
            const out = GLib.build_filenamev([this.dataDir, `wallpaper-${this.now()}.jpg`]);
            await this.compose(canvasPlan(monitors), this.shuffle(files), out, cancellable);
            if (cancellable.is_cancelled())
                return;
            this._apply(out);
            this.settings.set_string('last-layout', sig);
            this._deleteOthers(out);
        } catch (e) {
            if (!cancellable.is_cancelled())
                this.logger.warn(`Backdrops: ${e.message}`);
        }
    }

    _apply(path) {
        const uri = Gio.File.new_for_path(path).get_uri();
        this.background.set_string('picture-uri', uri);
        this.background.set_string('picture-uri-dark', uri);
        this.background.set_string('picture-options', 'spanned');
    }

    // Removes wallpapers from earlier layouts; the folder is ours.
    _deleteOthers(path) {
        const dir = Gio.File.new_for_path(this.dataDir);
        const en = dir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
        for (let info; (info = en.next_file(null));) {
            const name = info.get_name();
            if (WALLPAPER.test(name) && name !== GLib.path_get_basename(path))
                dir.get_child(name).delete(null);
        }
        en.close(null);
    }
}
