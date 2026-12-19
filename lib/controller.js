// Watches the monitor layout and, when it differs from the last one we made a
// wallpaper for, builds a new spanned wallpaper with a fresh image per monitor.
// Also builds one on request and, if an interval is set and not paused, that long
// after the last one; with one-at-a-time set, that replaces only the next monitor in
// turn. Images not shown yet are preferred until all have been shown.
// Single monitors can be rerolled, and images on the ignore list are never used.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {signature, canvasPlan} from './layout.js';
import {resolveFolder} from './folder.js';
import {listImages} from './scanner.js';
import {compose} from './composer.js';
import {shuffle, pickOrder, nextShown} from './picker.js';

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
        this._intervalId = null;
        this._cancellable = null;
        this._settingsIds = [];
        // Monitor that the next timed change replaces when one-at-a-time is set.
        this._next = 0;
    }

    start() {
        this._settingsIds = ['changed::interval', 'changed::paused'].map(signal =>
            this.settings.connect(signal, () => this._scheduleInterval()));
        this._scheduleInterval();
        this.monitorsChanged();
    }

    // New images now, even if the layout is unchanged.
    refresh() {
        if (this._timeoutId)
            this.timer.remove(this._timeoutId);
        this._timeoutId = null;
        return this._check(true);
    }

    // New images on the monitors at `indices` (left to right); the others keep theirs.
    // Rerolls asked for while one is running are combined, since that one gets cancelled.
    reroll(indices) {
        if (this._timeoutId)
            this.timer.remove(this._timeoutId);
        this._timeoutId = null;
        const running = this._replacing;
        if (running === null)
            return this._check(true);
        return this._check(true, new Set(running === undefined ? indices : [...running, ...indices]));
    }

    // Puts the image on monitor `index` on the ignore list and replaces it everywhere.
    ignore(index) {
        const current = this.settings.get_strv('current');
        const path = current[index];
        if (!path)
            return Promise.resolve();
        const ignored = this.settings.get_strv('ignored');
        if (!ignored.includes(path))
            this.settings.set_strv('ignored', [...ignored, path]);
        // _keep replaces an ignored image on every monitor that shows it, so no index is named.
        // Stryker disable next-line ArrayDeclaration: no index list changes what _keep replaces
        return this.reroll([]);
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
        this._settingsIds.forEach(id => this.settings.disconnect(id));
        this._settingsIds = [];
        if (this._intervalId)
            this.timer.remove(this._intervalId);
        this._intervalId = null;
        if (this._timeoutId)
            this.timer.remove(this._timeoutId);
        this._timeoutId = null;
        this._cancellable?.cancel();
        this._cancellable = null;
        this._replacing = undefined;
    }

    // Restarts the countdown to the next timed refresh; 0 minutes or paused means never.
    _scheduleInterval() {
        if (this._intervalId)
            this.timer.remove(this._intervalId);
        this._intervalId = null;
        const minutes = this.settings.get_uint('interval');
        if (minutes > 0 && !this.settings.get_boolean('paused')) {
            this._intervalId = this.timer.add(minutes * 60 * 1000, () => {
                this._intervalId = null;
                // Rescheduled first so a failed refresh still retries next interval.
                this._scheduleInterval();
                return this._tick();
            });
        }
    }

    // `replace`: monitor indices to give new images; all of them when null.
    // A timed change: the next monitor in turn when one-at-a-time is set, otherwise all.
    _tick() {
        const count = this.monitors().length;
        if (!this.settings.get_boolean('one-at-a-time') || count === 0)
            return this.refresh();
        const index = this._next % count;
        this._next = index + 1;
        return this.reroll([index]);
    }

    async _check(force = false, replace = null) {
        // Whatever is running was for an older layout.
        this._cancellable?.cancel();
        const cancellable = this._cancellable = new Gio.Cancellable();
        this._replacing = force ? replace : undefined;
        try {
            // Returning here still runs `finally`, so a later reroll is not mistaken
            // for one combined with this check.
            const monitors = this.monitors();
            const sig = signature(monitors);
            if (monitors.length === 0 || (!force && sig === this.settings.get_string('last-layout')))
                return;
            const folder = resolveFolder(this.settings.get_string('folder'));
            const ignored = new Set(this.settings.get_strv('ignored'));
            const files = (await this.listImages(folder, cancellable))
                .filter(f => !ignored.has(f));
            if (files.length === 0) {
                this.logger.warn(`Backdrops: No images found in ${folder}`);
                return;
            }
            const keep = this._keep(sig, monitors.length, replace, ignored);
            const onScreen = new Set(keep);
            const shown = this._loadShown();
            const out = GLib.build_filenamev([this.dataDir, `wallpaper-${this.now()}.jpg`]);
            const candidates = pickOrder(files.filter(f => !onScreen.has(f)), shown, this.shuffle);
            const {used, skipped} = await this.compose(canvasPlan(monitors), candidates, out, cancellable, keep,
                this.logger);
            if (cancellable.is_cancelled())
                return;
            this._apply(out);
            // A new layout gets all new images, so the turns start over.
            if (sig !== this.settings.get_string('last-layout'))
                this._next = 0;
            this.settings.set_string('last-layout', sig);
            this.settings.set_strv('current', used);
            this._saveShown(nextShown(files, shown, [...used, ...skipped]));
            this._deleteOthers(out);
            this._scheduleInterval();
        } catch (e) {
            if (!cancellable.is_cancelled())
                this.logger.warn(`Backdrops: ${e.message}`);
        } finally {
            if (this._cancellable === cancellable)
                this._replacing = undefined;
        }
    }

    // The current image per monitor, or null where it gets replaced. Only kept when the
    // wallpaper was made for this layout, so indices still match the monitors.
    _keep(sig, count, replace, ignored) {
        const current = this.settings.get_strv('current');
        if (!replace || sig !== this.settings.get_string('last-layout') || current.length !== count)
            return [];
        return current.map((p, i) => replace.has(i) || ignored.has(p) ? null : p);
    }

    // Images shown so far this round. Kept in a file: it can hold the whole folder.
    get _shownPath() {
        return GLib.build_filenamev([this.dataDir, 'shown.json']);
    }

    _loadShown() {
        try {
            const [, bytes] = GLib.file_get_contents(this._shownPath);
            const list = JSON.parse(new TextDecoder().decode(bytes));
            // Stryker disable next-line ArrayDeclaration: only used to look paths up; a bogus entry matches none
            return Array.isArray(list) ? list : [];
        } catch {
            // Missing or damaged: start a new round.
            // Stryker disable next-line ArrayDeclaration: only used to look paths up; a bogus entry matches none
            return [];
        }
    }

    _saveShown(list) {
        GLib.file_set_contents(this._shownPath, JSON.stringify(list));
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
        const en = dir.enumerate_children(Gio.FILE_ATTRIBUTE_STANDARD_NAME, Gio.FileQueryInfoFlags.NONE, null);
        for (let info; (info = en.next_file(null));) {
            const name = info.get_name();
            if (WALLPAPER.test(name) && name !== GLib.path_get_basename(path))
                dir.get_child(name).delete(null);
        }
        en.close(null);
    }
}
