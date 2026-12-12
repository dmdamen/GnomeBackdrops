import Gio from 'gi://Gio';
import {describe, it, expect, beforeEach, afterEach} from './harness.js';
import {listImages} from '../lib/scanner.js';
import {tempDir, rmrf, write, writeImage} from './util.js';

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

    it('lists only images directly in the folder when not recursive', async () => {
        const files = await listImages(dir, false);
        expect(files.sort()).toEqual([`${dir}/a.png`, `${dir}/b.jpg`]);
    });

    it('includes subfolders when recursive, skipping hidden entries', async () => {
        const files = await listImages(dir, true);
        expect(files.sort()).toEqual([
            `${dir}/a.png`, `${dir}/b.jpg`, `${dir}/sub/c.png`, `${dir}/sub/deeper/d.png`,
        ]);
    });

    it('rejects when the folder does not exist', async () => {
        await expect(listImages(`${dir}/missing`, true)).toReject();
    });

    it('can be cancelled', async () => {
        const c = new Gio.Cancellable();
        c.cancel();
        await expect(listImages(dir, true, c)).toReject();
    });
});
