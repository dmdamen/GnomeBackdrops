// Builds the combined wallpaper: one image per monitor rect, cropped to cover it,
// on a black canvas. Decoding and encoding run in GdkPixbuf's worker threads.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';
import {coverPlacement} from './crop.js';

Gio._promisify(Gio.File.prototype, 'read_async');
Gio._promisify(Gio.File.prototype, 'replace_async');
Gio._promisify(Gio.InputStream.prototype, 'close_async');
Gio._promisify(Gio.OutputStream.prototype, 'close_async');

// Runs a GdkPixbuf *_async call and resolves to its GAsyncResult.
function asyncResult(start) {
    return new Promise(resolve => start((_src, res) => resolve(res)));
}

async function load(path, cancellable) {
    const stream = await Gio.File.new_for_path(path).read_async(GLib.PRIORITY_DEFAULT, cancellable);
    try {
        const res = await asyncResult(cb => GdkPixbuf.Pixbuf.new_from_stream_async(stream, cancellable, cb));
        const pixbuf = GdkPixbuf.Pixbuf.new_from_stream_finish(res);
        // Camera photos: honour the EXIF rotation.
        return pixbuf.apply_embedded_orientation() ?? pixbuf;
    } finally {
        await stream.close_async(GLib.PRIORITY_DEFAULT, null);
    }
}

async function save(pixbuf, path, cancellable) {
    const file = Gio.File.new_for_path(path);
    try {
        file.get_parent().make_directory_with_parents(cancellable);
    } catch (e) {
        if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS))
            throw e;
    }
    const stream = await file.replace_async(null, false, Gio.FileCreateFlags.NONE,
        GLib.PRIORITY_DEFAULT, cancellable);
    const res = await asyncResult(cb =>
        pixbuf.save_to_streamv_async(stream, 'jpeg', ['quality'], ['92'], cancellable, cb));
    GdkPixbuf.Pixbuf.save_to_stream_finish(res);
    await stream.close_async(GLib.PRIORITY_DEFAULT, cancellable);
}

/**
 * Fills each rect of `plan` with an image and writes the result as JPEG to
 * `outPath`. Rect i shows `keep[i]` when that is set and loads; the other rects
 * take images from `candidates` in order (skipping ones that fail), reusing
 * images when there are not enough. Resolves to the path used for each rect and
 * the paths that could not be loaded.
 */
export async function compose(plan, candidates, outPath, cancellable = null, keep = []) {
    const skipped = [];
    const tryLoad = async path => {
        try {
            return {path, pixbuf: await load(path, cancellable)};
        } catch (e) {
            if (cancellable?.is_cancelled())
                throw e;
            skipped.push(path);
            console.warn(`Backdrops: skipping ${path}: ${e.message}`);
            return null;
        }
    };
    const pool = candidates[Symbol.iterator]();
    const fresh = async () => {
        for (const path of pool) {
            const image = await tryLoad(path);
            if (image)
                return image;
        }
        return null;
    };

    const picks = [];
    for (let i = 0; i < plan.rects.length; i++)
        picks.push((keep[i] && await tryLoad(keep[i])) || await fresh());
    const loaded = picks.filter(Boolean);
    if (loaded.length === 0)
        throw new Error('No usable images found');

    const canvas = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, false, 8, plan.width, plan.height);
    canvas.fill(0x000000ff);
    let reuse = 0;
    const used = plan.rects.map((rect, i) => {
        const {path, pixbuf} = picks[i] ?? loaded[reuse++ % loaded.length];
        const {scale, offsetX, offsetY} = coverPlacement(pixbuf.get_width(), pixbuf.get_height(), rect);
        pixbuf.composite(canvas, rect.x, rect.y, rect.width, rect.height,
            offsetX, offsetY, scale, scale, GdkPixbuf.InterpType.BILINEAR, 255);
        return path;
    });
    await save(canvas, outPath, cancellable);
    return {used, skipped};
}
