import Gio from 'gi://Gio';
import {describe, it, expect, beforeEach, afterEach} from './harness.js';
import {listImages} from '../lib/scanner.js';
import {tempDir, rmrf, write, writeImage, openFds} from './util.js';

describe('listImages', () => {
    let dir;
    beforeEach(() => {
        dir = tempDir();
        writeImage(`${dir}/a.png`, 4, 4, 0xff0000ff);
        writeImage(`${dir}/b.jpg`, 4, 4, 0x00ff00ff, 'jpeg');
        write(`${dir}/notes.txt`, 'hello');
        writeImage(`${dir}/.hidden.png`, 4, 4, 0x0000ffff);
        writeImage(`${dir}/sub/c.png`, 4, 4, 0x0000ffff);
        writeImage(`${dir}/sub/deeper/d.png`, 4, 4, 0x0000ffff);
        writeImage(`${dir}/.hiddendir/e.png`, 4, 4, 0x0000ffff);
    });
    afterEach(() => rmrf(dir));

    it('includes subfolders, skipping hidden entries', async () => {
        const files = await listImages(dir);
        expect(files.sort()).toEqual([
            `${dir}/a.png`, `${dir}/b.jpg`, `${dir}/sub/c.png`, `${dir}/sub/deeper/d.png`,
        ]);
    });

    it('skips links that point nowhere', async () => {
        Gio.File.new_for_path(`${dir}/gone.jpg`).make_symbolic_link('/nonexistent/x.jpg', null);
        expect((await listImages(dir)).includes(`${dir}/gone.jpg`)).toBeFalsy();
    });

    it('closes the folders it reads', async () => {
        await listImages(dir);
        const before = openFds();
        await listImages(dir);
        expect(openFds()).toBe(before);
    });

    it('rejects when the folder does not exist', async () => {
        await expect(listImages(`${dir}/missing`)).toReject();
    });

    it('can be cancelled', async () => {
        const c = new Gio.Cancellable();
        c.cancel();
        await expect(listImages(dir, c)).toReject();
    });
});
