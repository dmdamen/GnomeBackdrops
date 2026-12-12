import Gio from 'gi://Gio';
import GdkPixbuf from 'gi://GdkPixbuf';
import {describe, it, expect, beforeEach, afterEach} from './harness.js';
import {compose} from '../lib/composer.js';
import {tempDir, rmrf, write, writeImage, pixel} from './util.js';

const RED = 0xff0000ff, GREEN = 0x00ff00ff, BLUE = 0x0000ffff;

function expectColour(pb, x, y, rgb) {
    const got = pixel(pb, x, y);
    // JPEG output: allow small compression error.
    got.forEach((v, i) => expect(Math.abs(v - rgb[i]) <= 12).toBeTruthy());
}

describe('compose', () => {
    let dir, out;
    // Two monitors side by side, the second one lower, leaving a gap at top-right of the first.
    const plan = {
        width: 300, height: 150,
        rects: [{x: 0, y: 0, width: 100, height: 100}, {x: 100, y: 50, width: 200, height: 100}],
    };
    beforeEach(() => {
        dir = tempDir();
        out = `${dir}/out/wallpaper.jpg`;
    });
    afterEach(() => rmrf(dir));

    it('places a different image on each monitor and fills gaps with black', async () => {
        const red = writeImage(`${dir}/red.png`, 40, 30, RED);
        const green = writeImage(`${dir}/green.png`, 50, 50, GREEN);
        const {used, skipped} = await compose(plan, [red, green], out);
        expect(used).toEqual([red, green]);
        expect(skipped).toEqual([]);
        const pb = GdkPixbuf.Pixbuf.new_from_file(out);
        expect([pb.get_width(), pb.get_height()]).toEqual([300, 150]);
        expectColour(pb, 50, 50, [255, 0, 0]);
        expectColour(pb, 200, 100, [0, 255, 0]);
        expectColour(pb, 200, 10, [0, 0, 0]);
        expectColour(pb, 50, 140, [0, 0, 0]);
    });

    it('crops images to cover each monitor', async () => {
        // Left half blue, right half red; in a square rect the centre crop shows both halves.
        const pbSrc = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, false, 8, 400, 100);
        pbSrc.fill(BLUE);
        pbSrc.new_subpixbuf(200, 0, 200, 100).fill(RED);
        const src = `${dir}/split.png`;
        pbSrc.savev(src, 'png', [], []);
        const square = {width: 100, height: 100, rects: [{x: 0, y: 0, width: 100, height: 100}]};
        await compose(square, [src], out);
        const pb = GdkPixbuf.Pixbuf.new_from_file(out);
        expectColour(pb, 10, 50, [0, 0, 255]);
        expectColour(pb, 90, 50, [255, 0, 0]);
    });

    it('skips files that fail to load', async () => {
        write(`${dir}/broken.png`, 'not an image');
        const green = writeImage(`${dir}/green.png`, 10, 10, GREEN);
        const blue = writeImage(`${dir}/blue.jpg`, 10, 10, BLUE, 'jpeg');
        const {used, skipped} = await compose(plan, [`${dir}/broken.png`, `${dir}/missing.png`, green, blue], out);
        expect(used).toEqual([green, blue]);
        expect(skipped).toEqual([`${dir}/broken.png`, `${dir}/missing.png`]);
    });

    it('reuses images when there are fewer than monitors', async () => {
        const red = writeImage(`${dir}/red.png`, 10, 10, RED);
        const {used} = await compose(plan, [red], out);
        expect(used).toEqual([red, red]);
        const pb = GdkPixbuf.Pixbuf.new_from_file(out);
        expectColour(pb, 200, 100, [255, 0, 0]);
    });

    it('keeps the given image on a monitor and fills the others from the candidates', async () => {
        const red = writeImage(`${dir}/red.png`, 10, 10, RED);
        const green = writeImage(`${dir}/green.png`, 10, 10, GREEN);
        const {used} = await compose(plan, [green], out, null, [null, red]);
        expect(used).toEqual([green, red]);
        const pb = GdkPixbuf.Pixbuf.new_from_file(out);
        expectColour(pb, 50, 50, [0, 255, 0]);
        expectColour(pb, 200, 100, [255, 0, 0]);
    });

    it('replaces a kept image that fails to load', async () => {
        const red = writeImage(`${dir}/red.png`, 10, 10, RED);
        const green = writeImage(`${dir}/green.png`, 10, 10, GREEN);
        const {used, skipped} = await compose(plan, [green], out, null, [red, `${dir}/gone.png`]);
        expect(used).toEqual([red, green]);
        expect(skipped).toEqual([`${dir}/gone.png`]);
    });

    it('reuses a kept image when there are no candidates', async () => {
        const red = writeImage(`${dir}/red.png`, 10, 10, RED);
        const {used} = await compose(plan, [], out, null, [red, null]);
        expect(used).toEqual([red, red]);
    });

    it('rejects when no image can be loaded', async () => {
        write(`${dir}/broken.png`, 'nope');
        const e = await expect(compose(plan, [`${dir}/broken.png`], out)).toReject();
        expect(e.message).toContain('No usable images');
        expect(Gio.File.new_for_path(out).query_exists(null)).toBeFalsy();
    });

    it('can be cancelled', async () => {
        const red = writeImage(`${dir}/red.png`, 10, 10, RED);
        const c = new Gio.Cancellable();
        c.cancel();
        await expect(compose(plan, [red], out, c)).toReject();
        expect(Gio.File.new_for_path(out).query_exists(null)).toBeFalsy();
    });
});
