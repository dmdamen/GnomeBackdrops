// Downloads new images from the turned-on online sources into
// <image folder>/<source name>/ every INTERVAL_HOURS, and makes their
// thumbnails right away so menus and settings never decode full-size images.
// The time of the next download is kept in the `next-download` setting, so it
// survives restarts and the settings window can show it; setting it to 0
// downloads right away.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import {resolveFolder} from './folder.js';
import {SOURCES} from './sources.js';
import {loadThumbnail} from './thumbnails.js';
import {glibTimer} from './controller.js';

Gio._promisify(Soup.Session.prototype, 'send_and_read_async');
Gio._promisify(Gio.File.prototype, 'replace_contents_bytes_async', 'replace_contents_finish');

export const INTERVAL_HOURS = 6;
const INTERVAL_S = INTERVAL_HOURS * 60 * 60;

/** A fetch(url, cancellable) that resolves to the body as GLib.Bytes and rejects on any status but 200. */
export function soupFetch(session) {
    return async (url, cancellable) => {
        const message = Soup.Message.new('GET', url);
        const bytes = await session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, cancellable);
        // Only a plain 200 carries the whole file (no range requests, no empty bodies).
        const status = message.get_status();
        if (status !== Soup.Status.OK)
            throw new Error(`${url}: HTTP ${status}`);
        return bytes;
    };
}

const isCancelled = e => e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED);

export class Downloader {
    /**
     * @param {object} deps
     * @param {Gio.Settings} deps.settings extension settings
     * @param {(url: string, c: Gio.Cancellable) => Promise<GLib.Bytes>} deps.fetch
     */
    constructor({settings, fetch, timer = glibTimer, now = Date.now, thumbnail = loadThumbnail,
        logger = console, sources = SOURCES}) {
        Object.assign(this, {settings, fetch, timer, now, thumbnail, logger, sources});
        this._intervalId = null;
        this._cancellable = null;
        this._settingsIds = [];
    }

    start() {
        this._settingsIds = [
            ...['changed::sources', 'changed::folder'].map(signal =>
                this.settings.connect(signal, () => this.run())),
            this.settings.connect('changed::next-download', () => this._schedule()),
        ];
        return this._schedule();
    }

    stop() {
        this._settingsIds.forEach(id => this.settings.disconnect(id));
        this._settingsIds = [];
        if (this._intervalId)
            this.timer.remove(this._intervalId);
        this._intervalId = null;
        this._cancellable?.cancel();
        this._cancellable = null;
    }

    // Downloads now (cancelling a run in progress) and again after the interval.
    run() {
        this.settings.set_int64('next-download', Math.floor(this.now() / 1000) + INTERVAL_S);
        this._schedule();
        this._cancellable?.cancel();
        const cancellable = this._cancellable = new Gio.Cancellable();
        return this._download(cancellable);
    }

    // Waits for the stored next download time, or downloads right away when it has passed.
    _schedule() {
        if (this._intervalId)
            this.timer.remove(this._intervalId);
        this._intervalId = null;
        const waitMs = this.settings.get_int64('next-download') * 1000 - this.now();
        if (waitMs <= 0)
            return this.run();
        this._intervalId = this.timer.add(waitMs, () => {
            this._intervalId = null;
            return this._schedule();
        });
        return Promise.resolve();
    }

    async _download(cancellable) {
        const folder = resolveFolder(this.settings.get_string('folder'));
        const enabled = this.settings.get_strv('sources');
        for (const source of this.sources.filter(s => enabled.includes(s.id))) {
            try {
                const list = await this.fetch(source.url, cancellable);
                const entries = source.parse(new TextDecoder().decode(list.toArray()));
                const dir = GLib.build_filenamev([folder, source.name]);
                for (const {url, filename} of entries)
                    await this._fetchImage(url, GLib.build_filenamev([dir, filename]), cancellable);
            } catch (e) {
                if (isCancelled(e))
                    return;
                this.logger.warn(`Backdrops: ${source.name}: ${e.message}`);
            }
        }
    }

    // Saves `url` to `path` unless it is already there, then thumbnails it. An
    // image that cannot be decoded is removed again so it is never used.
    async _fetchImage(url, path, cancellable) {
        const file = Gio.File.new_for_path(path);
        if (file.query_exists(null))
            return;
        try {
            const bytes = await this.fetch(url, cancellable);
            GLib.mkdir_with_parents(file.get_parent().get_path(), 0o755);
            // Atomic: Gio writes a hidden temp file and renames it, so the scanner never
            // picks up half a download. The file does not exist yet, so nothing to back up.
            // Stryker disable next-line BooleanLiteral: no existing file, so no backup either way
            await file.replace_contents_bytes_async(bytes, null, false, Gio.FileCreateFlags.NONE, cancellable);
        } catch (e) {
            if (isCancelled(e))
                throw e;
            this.logger.warn(`Backdrops: could not download ${url}: ${e.message}`);
            return;
        }
        try {
            await this.thumbnail(path, cancellable);
        } catch (e) {
            if (isCancelled(e))
                throw e;
            file.delete(null);
            this.logger.warn(`Backdrops: ${url} is not a usable image: ${e.message}`);
        }
    }
}
