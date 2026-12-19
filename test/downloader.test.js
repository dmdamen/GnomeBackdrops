import Gio from 'gi://Gio';
import Soup from 'gi://Soup?version=3.0';
import GLib from 'gi://GLib';
import {describe, it, expect, beforeEach, afterEach} from './harness.js';
import {Downloader, soupFetch} from '../lib/downloader.js';
import {listImages} from '../lib/scanner.js';
import {tempDir, rmrf, writeImage} from './util.js';
import {FakeSettings, FakeTimer, deferred} from './fakes.js';

const SIX_HOURS = 6 * 60 * 60 * 1000;
const bytes = data => new GLib.Bytes(typeof data === 'string' ? new TextEncoder().encode(data) : data);
const exists = path => GLib.file_test(path, GLib.FileTest.EXISTS);
const ls = dir => exists(dir) ? [...GLib.spawn_command_line_sync(`ls -A ${GLib.shell_quote(dir)}`)[1]]
    .map(c => String.fromCharCode(c)).join('').split('\n').filter(Boolean) : [];

const idle = () => new Promise(r => GLib.idle_add(GLib.PRIORITY_LOW, () => {
    r();
    return GLib.SOURCE_REMOVE;
}));

describe('Downloader', () => {
    let dir, jpeg, settings, timer, clock, responses, fetched, thumbs, logs, downloader;

    beforeEach(() => {
        dir = tempDir();
        jpeg = GLib.file_get_contents(writeImage(`${dir}/fixture/img.jpg`, 4, 4, 0xff0000ff, 'jpeg'))[1];
        settings = new FakeSettings({'folder': `${dir}/pics`, 'sources': ['test'], 'next-download': 0});
        clock = 1_000_000;
        timer = new FakeTimer();
        responses = {
            'https://list': JSON.stringify(['a.jpg', 'b.jpg']),
            'https://img/a.jpg': jpeg,
            'https://img/b.jpg': jpeg,
        };
        fetched = [];
        thumbs = [];
        logs = [];
        downloader = new Downloader({
            settings,
            timer,
            now: () => clock,
            logger: {warn: m => logs.push(m)},
            fetch: async (url, cancellable) => {
                fetched.push(url);
                const r = await responses[url];
                if (r === undefined)
                    throw new Error(`${url}: HTTP 404`);
                expect(cancellable instanceof Gio.Cancellable).toBeTruthy();
                return bytes(r);
            },
            thumbnail: async path => {
                thumbs.push(path);
            },
            sources: [{
                id: 'test', name: 'Test', url: 'https://list',
                parse: text => JSON.parse(text).map(f => ({url: `https://img/${f}`, filename: f})),
            }, {
                id: 'off', name: 'Off', url: 'https://off', parse: () => [],
            }],
        });
    });
    afterEach(() => {
        downloader.stop();
        rmrf(dir);
    });

    it('downloads every listed image into the source subfolder and thumbnails it', async () => {
        await downloader.start();
        expect(ls(`${dir}/pics/Test`).sort()).toEqual(['a.jpg', 'b.jpg']);
        expect(thumbs).toEqual([`${dir}/pics/Test/a.jpg`, `${dir}/pics/Test/b.jpg`]);
        expect((await listImages(`${dir}/pics`)).sort()).toEqual([`${dir}/pics/Test/a.jpg`, `${dir}/pics/Test/b.jpg`]);
        expect(logs).toEqual([]);
    });

    it('only downloads images that are not there yet', async () => {
        writeImage(`${dir}/pics/Test/a.jpg`, 4, 4, 0x00ff00ff, 'jpeg');
        await downloader.start();
        expect(fetched).toEqual(['https://list', 'https://img/b.jpg']);
        expect(thumbs).toEqual([`${dir}/pics/Test/b.jpg`]);
    });

    it('skips sources that are turned off', async () => {
        await downloader.start();
        expect(fetched.includes('https://off')).toBeFalsy();
        settings.values.sources = [];
        fetched = [];
        await downloader.run();
        expect(fetched).toEqual([]);
    });

    it('leaves no file behind when an image fails to download, and keeps going', async () => {
        delete responses['https://img/a.jpg'];
        await downloader.start();
        expect(ls(`${dir}/pics/Test`)).toEqual(['b.jpg']);
        expect(logs.length).toBe(1);
        expect(logs[0]).toContain('could not download https://img/a.jpg');
    });

    it('removes an image that cannot be thumbnailed', async () => {
        downloader.thumbnail = async path => {
            if (path.endsWith('a.jpg'))
                throw new Error('bad image');
        };
        await downloader.start();
        expect(ls(`${dir}/pics/Test`)).toEqual(['b.jpg']);
        expect(logs[0]).toContain('not a usable image');
    });

    it('logs and gives up on a source whose list cannot be fetched', async () => {
        delete responses['https://list'];
        await downloader.start();
        expect(exists(`${dir}/pics/Test`)).toBeFalsy();
        expect(logs[0]).toContain('Test: https://list: HTTP 404');
    });

    it('downloads right away when the next download time has passed, and stores the next one', async () => {
        settings.values['next-download'] = 999;
        await downloader.start();
        expect(fetched[0]).toBe('https://list');
        expect(settings.values['next-download']).toBe(1000 + SIX_HOURS / 1000);
        expect(timer.delays()).toEqual([SIX_HOURS]);
    });

    it('waits for a stored next download time that is still ahead', async () => {
        settings.values['next-download'] = 1000 + 60;
        await downloader.start();
        expect(fetched).toEqual([]);
        expect(timer.delays()).toEqual([60 * 1000]);
        clock += 60 * 1000;
        await timer.fire();
        expect(fetched[0]).toBe('https://list');
        expect(settings.values['next-download']).toBe(1060 + SIX_HOURS / 1000);
        expect(timer.delays()).toEqual([SIX_HOURS]);
    });

    it('downloads now when the next download time is reset to 0', async () => {
        await downloader.start();
        fetched = [];
        settings.set_int64('next-download', 0);
        await idle();
        expect(fetched[0]).toBe('https://list');
        expect(timer.delays()).toEqual([SIX_HOURS]);
    });

    it('runs again when sources or folder change', async () => {
        await downloader.start();
        let runs = 0;
        downloader.run = () => runs++;
        settings.set_strv('sources', ['test']);
        settings._set('folder', `${dir}/other`);
        expect(runs).toBe(2);
    });

    it('can be stopped before it starts', () => {
        downloader.stop();
        expect(timer.pending.size).toBe(0);
    });

    it('stop() stops listening for setting changes', async () => {
        await downloader.start();
        downloader.stop();
        let runs = 0;
        downloader.run = () => runs++;
        settings.set_strv('sources', ['test']);
        settings._set('folder', `${dir}/other`);
        settings.set_int64('next-download', 0);
        expect(runs).toBe(0);
        expect(timer.pending.size).toBe(0);
    });

    it('stops quietly and keeps the image when thumbnailing is cancelled', async () => {
        downloader.thumbnail = async () => {
            throw new Gio.IOErrorEnum({code: Gio.IOErrorEnum.CANCELLED, message: 'cancelled'});
        };
        await downloader.start();
        expect(ls(`${dir}/pics/Test`)).toEqual(['a.jpg']);
        expect(fetched).toEqual(['https://list', 'https://img/a.jpg']);
        expect(logs).toEqual([]);
    });

    it('stop() cancels a download in progress and the timer', async () => {
        const slow = deferred();
        responses['https://img/a.jpg'] = slow.promise;
        const running = downloader.start();
        await idle();
        downloader.stop();
        expect(timer.pending.size).toBe(0);
        slow.resolve(jpeg);
        await running;
        expect(ls(`${dir}/pics/Test`)).toEqual([]);
        expect(logs).toEqual([]);
    });
});

describe('soupFetch', () => {
    let server, base, session, seen;
    beforeEach(() => {
        server = new Soup.Server();
        server.add_handler('/', (_srv, msg, path) => {
            seen = msg.get_method();
            msg.set_status(Number(path.slice(1)), null);
            msg.set_response('text/plain', Soup.MemoryUse.COPY, new TextEncoder().encode('body'));
        });
        server.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
        base = server.get_uris()[0].to_string().replace(/\/$/, '');
        session = new Soup.Session({timeout: 5});
    });
    afterEach(() => {
        session.abort();
        server.disconnect();
    });

    it('GETs the url and resolves to the body on 200', async () => {
        const body = await soupFetch(session)(`${base}/200`, null);
        expect(new TextDecoder().decode(body.toArray())).toBe('body');
        expect(seen).toBe('GET');
    });

    it('rejects on any other status, naming the url', async () => {
        for (const status of [204, 300, 404]) {
            const e = await expect(soupFetch(session)(`${base}/${status}`, null)).toReject();
            expect(e.message).toBe(`${base}/${status}: HTTP ${status}`);
        }
    });
});
