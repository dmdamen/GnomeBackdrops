// Image previews through the shared freedesktop thumbnail cache
// (~/.cache/thumbnails/large), so images GNOME Files has already seen load
// instantly and the ones we decode are cached for everyone.
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

Gio._promisify(Gio.File.prototype, 'read_async');
Gio._promisify(Gio.File.prototype, 'query_info_async');
Gio._promisify(GdkPixbuf.Pixbuf, 'new_from_stream_async', 'new_from_stream_finish');
Gio._promisify(GdkPixbuf.Pixbuf, 'new_from_stream_at_scale_async', 'new_from_stream_finish');

// Longest side of a "large" thumbnail in the cache spec.
export const SIZE = 256;

/** Where the large thumbnail for `uri` lives in the cache. */
export function thumbnailPath(uri, cacheDir = GLib.get_user_cache_dir()) {
    const name = `${GLib.compute_checksum_for_string(GLib.ChecksumType.MD5, uri, -1)}.png`;
    return GLib.build_filenamev([cacheDir, 'thumbnails', 'large', name]);
}

/**
 * Resolves to a pixbuf of `path` at most SIZE pixels on its longest side. Uses
 * the cached thumbnail when it matches the file's URI and modification time;
 * otherwise decodes the image and stores a new thumbnail. Rejects when the image
 * cannot be read.
 */
export async function loadThumbnail(path, cancellable = null, cacheDir = GLib.get_user_cache_dir()) {
    return (await lookup(path, cancellable, cacheDir)).pixbuf;
}

/**
 * Resolves to the URI of an up-to-date cached thumbnail of `path`, creating it
 * when needed, or to the image's own URI when the cache cannot be written.
 * Rejects when the image cannot be read.
 */
export async function thumbnailUri(path, cancellable = null, cacheDir = GLib.get_user_cache_dir()) {
    const {cachePath} = await lookup(path, cancellable, cacheDir);
    return Gio.File.new_for_path(cachePath ?? path).get_uri();
}

// Resolves to {pixbuf, cachePath}, where cachePath is null when no valid
// thumbnail could be stored.
async function lookup(path, cancellable, cacheDir) {
    const file = Gio.File.new_for_path(path);
    const uri = file.get_uri();
    const info = await file.query_info_async('time::modified', Gio.FileQueryInfoFlags.NONE,
        GLib.PRIORITY_DEFAULT, cancellable);
    const mtime = String(info.get_attribute_uint64('time::modified'));
    const cachePath = thumbnailPath(uri, cacheDir);

    try {
        const cached = await read(Gio.File.new_for_path(cachePath), cancellable);
        if (cached.get_option('tEXt::Thumb::URI') === uri && cached.get_option('tEXt::Thumb::MTime') === mtime)
            return {pixbuf: cached, cachePath};
    } catch (e) {
        if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
            throw e;
        // No usable cached thumbnail: make one below.
    }

    const pixbuf = await read(file, cancellable, SIZE);
    try {
        save(pixbuf, cachePath, uri, mtime);
        return {pixbuf, cachePath};
    } catch (e) {
        console.warn(`Backdrops: could not cache thumbnail for ${path}: ${e.message}`);
        return {pixbuf, cachePath: null};
    }
}

async function read(file, cancellable, size = 0) {
    const stream = await file.read_async(GLib.PRIORITY_DEFAULT, cancellable);
    try {
        return size
            ? await GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(stream, size, size, true, cancellable)
            : await GdkPixbuf.Pixbuf.new_from_stream_async(stream, cancellable);
    } finally {
        stream.close(null);
    }
}

// Writes to a temporary file first so other readers never see half a thumbnail.
function save(pixbuf, cachePath, uri, mtime) {
    GLib.mkdir_with_parents(GLib.path_get_dirname(cachePath), 0o700);
    const tmp = `${cachePath}.${GLib.uuid_string_random()}.tmp`;
    pixbuf.savev(tmp, 'png', ['tEXt::Thumb::URI', 'tEXt::Thumb::MTime'], [uri, mtime]);
    Gio.File.new_for_path(tmp).move(Gio.File.new_for_path(cachePath), Gio.FileCopyFlags.OVERWRITE, null, null);
}
