import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {describe, it, expect, beforeEach, afterEach} from './harness.js';
import {loadThumbnail, thumbnailPath, thumbnailUri, SIZE} from '../lib/thumbnails.js';
import {tempDir, rmrf, write, writeImage, openFds} from './util.js';

describe('loadThumbnail', () => {
    let dir, cache, image, uri;
    beforeEach(() => {
        dir = tempDir();
        cache = `${dir}/cache`;
        image = writeImage(`${dir}/img.png`, 1600, 900, 0xff0000ff);
        uri = Gio.File.new_for_path(image).get_uri();
    });
    afterEach(() => rmrf(dir));

    const mtimeOf = path => String(Gio.File.new_for_path(path)
        .query_info('time::modified', 0, null).get_attribute_uint64('time::modified'));

    it('uses the freedesktop cache location', () => {
        expect(thumbnailPath('file:///a.jpg', '/c'))
            .toBe(`/c/thumbnails/large/${GLib.compute_checksum_for_string(GLib.ChecksumType.MD5, 'file:///a.jpg', -1)}.png`);
    });

    it('decodes a scaled image and caches it with URI and mtime', async () => {
        const pixbuf = await loadThumbnail(image, null, cache);
        expect([pixbuf.get_width(), pixbuf.get_height()]).toEqual([SIZE, 144]);
        const cached = GdkPixbuf.Pixbuf.new_from_file(thumbnailPath(uri, cache));
        expect(cached.get_option('tEXt::Thumb::URI')).toBe(uri);
        expect(cached.get_option('tEXt::Thumb::MTime')).toBe(mtimeOf(image));
    });

    it('returns a matching cached thumbnail without decoding the image', async () => {
        // A blue 10x10 "thumbnail" proves the cache, not the red image, was used.
        const path = thumbnailPath(uri, cache);
        writeImage(path, 10, 10, 0x0000ffff);
        GdkPixbuf.Pixbuf.new_from_file(path)
            .savev(path, 'png', ['tEXt::Thumb::URI', 'tEXt::Thumb::MTime'], [uri, mtimeOf(image)]);
        const pixbuf = await loadThumbnail(image, null, cache);
        expect(pixbuf.get_width()).toBe(10);
    });

    it('replaces a thumbnail made for an older version of the file', async () => {
        const path = thumbnailPath(uri, cache);
        writeImage(path, 10, 10, 0x0000ffff);
        GdkPixbuf.Pixbuf.new_from_file(path)
            .savev(path, 'png', ['tEXt::Thumb::URI', 'tEXt::Thumb::MTime'], [uri, '1']);
        const pixbuf = await loadThumbnail(image, null, cache);
        expect(pixbuf.get_width()).toBe(SIZE);
        expect(GdkPixbuf.Pixbuf.new_from_file(path).get_option('tEXt::Thumb::MTime')).toBe(mtimeOf(image));
    });

    it('replaces a thumbnail made for another file', async () => {
        const path = thumbnailPath(uri, cache);
        writeImage(path, 10, 10, 0x0000ffff);
        GdkPixbuf.Pixbuf.new_from_file(path)
            .savev(path, 'png', ['tEXt::Thumb::URI', 'tEXt::Thumb::MTime'], ['file:///other.png', mtimeOf(image)]);
        const pixbuf = await loadThumbnail(image, null, cache);
        expect(pixbuf.get_width()).toBe(SIZE);
    });

    it('closes the files it reads', async () => {
        await loadThumbnail(image, null, cache);
        const before = openFds();
        await loadThumbnail(image, null, cache);
        expect(openFds()).toBe(before);
    });

    it('logs when the cache is not writable', async () => {
        const logs = [];
        write(`${dir}/file-not-dir`, 'x');
        await loadThumbnail(image, null, `${dir}/file-not-dir`, {warn: m => logs.push(m)});
        expect(logs.length).toBe(1);
        expect(logs[0].startsWith(`Backdrops: could not cache thumbnail for ${image}: `)).toBeTruthy();
    });

    it('still returns the thumbnail when the cache is not writable', async () => {
        write(`${dir}/file-not-dir`);
        const pixbuf = await loadThumbnail(image, null, `${dir}/file-not-dir`);
        expect(pixbuf.get_width()).toBe(SIZE);
    });

    it('rejects missing and broken images', async () => {
        write(`${dir}/broken.png`, 'not an image');
        for (const path of [`${dir}/missing.png`, `${dir}/broken.png`]) {
            let error = null;
            await loadThumbnail(path, null, cache).catch(e => (error = e));
            expect(error !== null).toBe(true);
        }
    });

    it('rejects with CANCELLED when cancelled', async () => {
        const cancel = new Gio.Cancellable();
        cancel.cancel();
        let error = null;
        await loadThumbnail(image, cancel, cache).catch(e => (error = e));
        expect(error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED)).toBe(true);
    });
});

describe('thumbnailUri', () => {
    let dir;
    beforeEach(() => (dir = tempDir()));
    afterEach(() => rmrf(dir));

    it('points at the cached thumbnail, creating it if needed', async () => {
        const image = writeImage(`${dir}/img.png`, 1600, 900, 0xff0000ff);
        const uri = await thumbnailUri(image, null, `${dir}/cache`);
        const cachePath = thumbnailPath(Gio.File.new_for_path(image).get_uri(), `${dir}/cache`);
        expect(uri).toBe(Gio.File.new_for_path(cachePath).get_uri());
        expect(GdkPixbuf.Pixbuf.new_from_file(cachePath).get_width()).toBe(SIZE);
    });

    it('falls back to the image itself when the cache is not writable', async () => {
        const image = writeImage(`${dir}/img.png`, 1600, 900, 0xff0000ff);
        write(`${dir}/file-not-dir`);
        expect(await thumbnailUri(image, null, `${dir}/file-not-dir`))
            .toBe(Gio.File.new_for_path(image).get_uri());
    });
});
