import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {describe, it, expect, beforeEach, afterEach} from './harness.js';
import {Controller, glibTimer} from '../lib/controller.js';
import {canvasPlan, signature} from '../lib/layout.js';
import {defaultFolder} from '../lib/folder.js';
import {tempDir, rmrf, write} from './util.js';
import {FakeSettings, FakeTimer, deferred} from './fakes.js';

const readShown = dir => JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${dir}/shown.json`)[1]));
const mon = (x, w = 1920, h = 1080) => ({x, y: 0, width: w, height: h, geometry_scale: 1});
const ONE = [mon(0)];
const TWO = [mon(0), mon(1920, 2560, 1440)];

describe('Controller', () => {
    let dir, monitors, settings, background, timer, calls, logs, controller, composeImpl, listImpl;

    beforeEach(() => {
        dir = tempDir();
        monitors = ONE;
        settings = new FakeSettings({'folder': '/pics', 'interval': 0, 'paused': false, 'one-at-a-time': false, 'current': [], 'ignored': [], 'last-layout': ''});
        background = new FakeSettings({'picture-uri': 'file:///old.jpg', 'picture-uri-dark': 'file:///old.jpg', 'picture-options': 'zoom'});
        timer = new FakeTimer();
        calls = {list: [], compose: []};
        logs = [];
        listImpl = async () => ['/pics/a.jpg', '/pics/b.jpg', '/pics/c.jpg'];
        composeImpl = async (plan, files, out, cancellable, keep = []) => {
            write(out, 'jpeg');
            const fresh = [...files];
            return {used: plan.rects.map((r, i) => keep[i] ?? fresh.shift()), skipped: []};
        };
        let clock = 1000;
        controller = new Controller({
            monitors: () => monitors,
            settings,
            background,
            dataDir: dir,
            timer,
            now: () => clock++,
            shuffle: list => [...list].reverse(),
            logger: {warn: m => logs.push(m)},
            listImages: (...args) => {
                calls.list.push(args);
                return listImpl(...args);
            },
            compose: (...args) => {
                calls.compose.push(args);
                return composeImpl(...args);
            },
        });
    });
    afterEach(() => rmrf(dir));

    it('waits a debounce interval after start before checking', () => {
        controller.start();
        expect([...timer.pending.values()][0].ms).toBe(1000);
        expect(calls.list.length).toBe(0);
    });

    it('collapses a burst of monitor changes into one check', () => {
        controller.start();
        controller.monitorsChanged();
        controller.monitorsChanged();
        expect(timer.pending.size).toBe(1);
    });

    it('sets a new spanned wallpaper when the layout differs from the stored one', async () => {
        controller.start();
        await timer.fire();
        expect(calls.list.length).toBe(1);
        expect(calls.list[0][0]).toBe('/pics');
        const [plan, files, out, cancellable] = calls.compose[0];
        expect(plan).toEqual(canvasPlan(ONE));
        expect(files).toEqual(['/pics/c.jpg', '/pics/b.jpg', '/pics/a.jpg']);
        expect(out).toBe(`${dir}/wallpaper-1000.jpg`);
        expect(cancellable instanceof Gio.Cancellable).toBeTruthy();
        const uri = Gio.File.new_for_path(out).get_uri();
        expect(background.values).toEqual({'picture-uri': uri, 'picture-uri-dark': uri, 'picture-options': 'spanned'});
        expect(settings.values['last-layout']).toBe('1920x1080+0+0@1');
    });

    it('does nothing when the layout matches the stored one', async () => {
        settings.values['last-layout'] = '1920x1080+0+0@1';
        controller.start();
        await timer.fire();
        expect(calls.list.length).toBe(0);
        expect(background.values['picture-uri']).toBe('file:///old.jpg');
    });

    it('refreshes again when switching from one to two monitors', async () => {
        controller.start();
        await timer.fire();
        monitors = TWO;
        controller.monitorsChanged();
        await timer.fire();
        expect(calls.compose.length).toBe(2);
        expect(calls.compose[1][0]).toEqual(canvasPlan(TWO));
        expect(settings.values['last-layout']).toBe('1920x1080+0+0@1;2560x1440+1920+0@1');
        expect(background.values['picture-uri']).toBe(Gio.File.new_for_path(`${dir}/wallpaper-1001.jpg`).get_uri());
    });

    it('uses the default folder when none is set', async () => {
        settings.values.folder = '';
        controller.start();
        await timer.fire();
        expect(calls.list[0][0]).toBe(defaultFolder());
    });

    it('ignores an empty monitor list', async () => {
        monitors = [];
        controller.start();
        await timer.fire();
        expect(calls.list.length).toBe(0);
    });

    it('keeps the wallpaper and warns when the folder has no images', async () => {
        listImpl = async () => [];
        controller.start();
        await timer.fire();
        expect(calls.compose.length).toBe(0);
        expect(background.values['picture-uri']).toBe('file:///old.jpg');
        expect(settings.values['last-layout']).toBe('');
        expect(logs[0]).toContain('No images found in /pics');
    });

    it('keeps the wallpaper and warns when the folder cannot be read', async () => {
        listImpl = async () => {
            throw new Error('No such file');
        };
        controller.start();
        await timer.fire();
        expect(background.values['picture-uri']).toBe('file:///old.jpg');
        expect(logs[0]).toContain('No such file');
    });

    it('keeps the wallpaper and warns when composing fails', async () => {
        composeImpl = async () => {
            throw new Error('No usable images found');
        };
        controller.start();
        await timer.fire();
        expect(background.values['picture-uri']).toBe('file:///old.jpg');
        expect(settings.values['last-layout']).toBe('');
        expect(logs[0]).toContain('No usable images found');
    });

    it('deletes earlier wallpapers it made, keeping other files', async () => {
        write(`${dir}/wallpaper-1.jpg`);
        write(`${dir}/wallpaper-12.jpg`);
        write(`${dir}/keep.txt`);
        write(`${dir}/old-wallpaper-1.jpg`);
        write(`${dir}/wallpaper-1.jpg.bak`);
        write(`${dir}/wallpaper-x.jpg`);
        controller.start();
        await timer.fire();
        const names = [];
        const en = Gio.File.new_for_path(dir).enumerate_children('standard::name', 0, null);
        for (let info; (info = en.next_file(null));)
            names.push(info.get_name());
        expect(names.sort()).toEqual(['keep.txt', 'old-wallpaper-1.jpg', 'shown.json', 'wallpaper-1.jpg.bak',
            'wallpaper-1000.jpg', 'wallpaper-x.jpg']);
    });

    it('cancels a running refresh when the layout changes again, even back to the stored one', async () => {
        settings.values['last-layout'] = '1920x1080+0+0@1';
        const slow = deferred();
        composeImpl = () => slow.promise;
        monitors = TWO;
        controller.start();
        const first = timer.fire();
        await null;
        await null;
        const cancellable = calls.compose[0][3];
        monitors = ONE;
        controller.monitorsChanged();
        await timer.fire();
        expect(cancellable.is_cancelled()).toBeTruthy();
        slow.reject(new Gio.IOErrorEnum({code: Gio.IOErrorEnum.CANCELLED, message: 'cancelled'}));
        await first;
        expect(background.values['picture-uri']).toBe('file:///old.jpg');
        expect(settings.values['last-layout']).toBe('1920x1080+0+0@1');
        expect(logs.length).toBe(0);
    });

    it('does not apply a wallpaper that finished after being cancelled', async () => {
        const slow = deferred();
        composeImpl = () => slow.promise;
        controller.start();
        const job = timer.fire();
        await null;
        await null;
        controller.stop();
        slow.resolve(['/pics/a.jpg']);
        await job;
        expect(background.values['picture-uri']).toBe('file:///old.jpg');
    });

    it('refresh makes new images even when the layout is unchanged', async () => {
        settings.values['last-layout'] = '1920x1080+0+0@1';
        controller.start();
        await controller.refresh();
        expect(timer.pending.size).toBe(0);
        expect(calls.compose.length).toBe(1);
        expect(background.values['picture-uri']).toBe(Gio.File.new_for_path(`${dir}/wallpaper-1000.jpg`).get_uri());
    });

    it('rerolls only the chosen monitors', async () => {
        monitors = TWO;
        controller.start();
        await timer.fire();
        expect(settings.values.current).toEqual(['/pics/c.jpg', '/pics/b.jpg']);
        await controller.reroll([1]);
        const [, files, , , keep] = calls.compose[1];
        expect(keep).toEqual(['/pics/c.jpg', null]);
        expect(files).toEqual(['/pics/a.jpg', '/pics/b.jpg']);
        expect(settings.values.current).toEqual(['/pics/c.jpg', '/pics/a.jpg']);
    });

    it('rerolls every monitor when the layout changed since the last wallpaper', async () => {
        settings.values['last-layout'] = 'other';
        settings.values.current = ['/pics/a.jpg'];
        controller.start();
        await controller.reroll([1]);
        expect(calls.compose[0][4]).toEqual([]);
    });

    it('ignores an image and replaces it on every monitor that shows it', async () => {
        monitors = TWO;
        settings.values['last-layout'] = signature(TWO);
        settings.values.current = ['/pics/a.jpg', '/pics/b.jpg'];
        controller.start();
        await controller.ignore(0);
        expect(settings.values.ignored).toEqual(['/pics/a.jpg']);
        const [, files, , , keep] = calls.compose[0];
        expect(keep).toEqual([null, '/pics/b.jpg']);
        expect(files).toEqual(['/pics/c.jpg']);
        await controller.ignore(5);
        expect(calls.compose.length).toBe(1);
    });

    it('combines a reroll with the one still running', async () => {
        monitors = [mon(0), mon(1920), mon(3840)];
        settings.values['last-layout'] = signature(monitors);
        settings.values.current = ['/pics/a.jpg', '/pics/b.jpg', '/pics/c.jpg'];
        const slow = deferred();
        const realCompose = composeImpl;
        composeImpl = () => slow.promise;
        controller.start();
        const first = controller.reroll([0]);
        await null;
        composeImpl = realCompose;
        await controller.reroll([2]);
        slow.reject(new Gio.IOErrorEnum({code: Gio.IOErrorEnum.CANCELLED, message: 'cancelled'}));
        await first;
        expect(calls.compose[1][4]).toEqual([null, '/pics/b.jpg', null]);
        // A full refresh still running stays a full refresh.
        composeImpl = () => slow.promise;
        controller.refresh();
        await null;
        composeImpl = realCompose;
        await controller.reroll([1]);
        expect(calls.compose[3][4]).toEqual([]);
    });

    it('never uses ignored images', async () => {
        settings.values.ignored = ['/pics/c.jpg', '/pics/b.jpg'];
        controller.start();
        await timer.fire();
        expect(calls.compose[0][1]).toEqual(['/pics/a.jpg']);
    });

    it('schedules no timed refresh when the interval is 0', () => {
        controller.start();
        expect(timer.delays()).toEqual([1000]);
    });

    it('refreshes after the interval even when the layout is unchanged', async () => {
        settings.values['last-layout'] = '1920x1080+0+0@1';
        settings.values.interval = 30;
        controller.start();
        await timer.fire(1000);
        expect(calls.compose.length).toBe(0);
        await timer.fire(30 * 60 * 1000);
        expect(calls.compose.length).toBe(1);
        expect(timer.delays()).toEqual([30 * 60 * 1000]);
    });

    it('restarts the countdown after each new wallpaper', async () => {
        settings.values.interval = 10;
        controller.start();
        const first = timer.pending.keys().next().value;
        await timer.fire(1000);
        expect(timer.pending.has(first)).toBeFalsy();
        expect(timer.delays()).toEqual([10 * 60 * 1000]);
    });

    describe('one at a time', () => {
        const THREE = [mon(0), mon(1920), mon(3840)];
        const MIN = 10 * 60 * 1000;
        const replaced = () => calls.compose.at(-1)[4].flatMap((p, i) => p === null ? [i] : []);

        beforeEach(async () => {
            monitors = THREE;
            listImpl = async () => ['/pics/a.jpg', '/pics/b.jpg', '/pics/c.jpg', '/pics/d.jpg', '/pics/e.jpg', '/pics/f.jpg'];
            settings.values.interval = 10;
            settings.values['one-at-a-time'] = true;
            controller.start();
            await timer.fire(1000);
        });

        it('changes one monitor per interval, in turn', async () => {
            const turns = [];
            for (let i = 0; i < 4; i++) {
                await timer.fire(MIN);
                turns.push(replaced());
            }
            expect(turns).toEqual([[0], [1], [2], [0]]);
            expect(timer.delays()).toEqual([MIN]);
        });

        it('changes every monitor per interval when switched off', async () => {
            settings.values['one-at-a-time'] = false;
            await timer.fire(MIN);
            expect(calls.compose.at(-1)[4]).toEqual([]);
        });

        it('starts over at the first monitor after a layout change', async () => {
            await timer.fire(MIN);
            await timer.fire(MIN);
            monitors = [mon(0), mon(1920), mon(3840, 2560, 1440)];
            controller.monitorsChanged();
            await timer.fire(1000);
            expect(calls.compose.at(-1)[4]).toEqual([]);
            expect(timer.delays()).toEqual([MIN]);
            await timer.fire(MIN);
            expect(replaced()).toEqual([0]);
        });

        it('keeps taking turns after a moment without monitors', async () => {
            const three = monitors;
            monitors = [];
            await timer.fire(MIN);
            monitors = three;
            await timer.fire(MIN);
            expect(replaced().length).toBe(1);
        });

        it('wraps around when monitors are removed', async () => {
            await timer.fire(MIN);
            await timer.fire(MIN);
            await timer.fire(MIN);
            monitors = [mon(0), mon(1920)];
            settings.values['last-layout'] = signature(monitors);
            settings.values.current = ['/pics/a.jpg', '/pics/b.jpg'];
            await timer.fire(MIN);
            expect(replaced()).toEqual([1]);
        });
    });

    it('keeps the timed refresh going when a refresh fails', async () => {
        settings.values.interval = 5;
        listImpl = async () => [];
        controller.start();
        await timer.fire(1000);
        await timer.fire(5 * 60 * 1000);
        expect(timer.delays()).toEqual([5 * 60 * 1000]);
    });

    it('reschedules when the interval setting changes', () => {
        controller.start();
        settings.set_uint('interval', 15);
        expect(timer.delays()).toEqual([1000, 15 * 60 * 1000]);
        settings.set_uint('interval', 0);
        expect(timer.delays()).toEqual([1000]);
    });

    it('records the image on each monitor', async () => {
        monitors = TWO;
        controller.start();
        await timer.fire();
        expect(settings.values.current).toEqual(['/pics/c.jpg', '/pics/b.jpg']);
    });

    it('shows every image once before repeating one', async () => {
        controller.start();
        await timer.fire();
        await controller.refresh();
        await controller.refresh();
        expect(calls.compose.map(c => c[1][0])).toEqual(['/pics/c.jpg', '/pics/b.jpg', '/pics/a.jpg']);
        // New round.
        await controller.refresh();
        expect(calls.compose[3][1]).toEqual(['/pics/c.jpg', '/pics/b.jpg', '/pics/a.jpg']);
    });

    it('remembers shown images across restarts', async () => {
        controller.start();
        await timer.fire();
        expect(readShown(dir)).toEqual(['/pics/c.jpg']);
        controller.stop();
        await controller.refresh();
        expect(calls.compose[1][1]).toEqual(['/pics/b.jpg', '/pics/a.jpg', '/pics/c.jpg']);
    });

    it('counts unloadable images as shown so they do not block the round', async () => {
        composeImpl = async (plan, files, out) => {
            write(out, 'jpeg');
            return {used: [files[1]], skipped: [files[0]]};
        };
        controller.start();
        await timer.fire();
        expect(readShown(dir)).toEqual(['/pics/b.jpg', '/pics/c.jpg']);
    });

    it('starts a new round when the shown file is damaged', async () => {
        write(`${dir}/shown.json`, '{not json');
        controller.start();
        await timer.fire();
        expect(calls.compose[0][1]).toEqual(['/pics/c.jpg', '/pics/b.jpg', '/pics/a.jpg']);
        write(`${dir}/shown.json`, '{"a": 1}');
        await controller.refresh();
        expect(calls.compose[1][1]).toEqual(['/pics/c.jpg', '/pics/b.jpg', '/pics/a.jpg']);
    });

    it('pausing removes the timed refresh and resuming restarts it', () => {
        settings.values.interval = 15;
        controller.start();
        settings.set_boolean('paused', true);
        expect(timer.delays()).toEqual([1000]);
        settings.set_boolean('paused', false);
        expect(timer.delays()).toEqual([1000, 15 * 60 * 1000]);
    });

    it('schedules no timed refresh when started paused', () => {
        settings.values.interval = 15;
        settings.values.paused = true;
        controller.start();
        expect(timer.delays()).toEqual([1000]);
    });

    it('stop removes the timed refresh and stops listening for interval changes', () => {
        settings.values.interval = 15;
        controller.start();
        controller.stop();
        expect(timer.pending.size).toBe(0);
        settings.set_uint('interval', 20);
        settings.set_boolean('paused', true);
        expect(timer.pending.size).toBe(0);
    });

    it('can be stopped before it starts', () => {
        controller.stop();
        expect(timer.pending.size).toBe(0);
    });

    it('reroll replaces a pending layout check', async () => {
        controller.start();
        await timer.fire(1000);
        controller.monitorsChanged();
        await controller.reroll([0]);
        expect(timer.delays()).toEqual([]);
    });

    it('reroll without a pending check removes no timer', async () => {
        controller.start();
        await timer.fire(1000);
        const removed = [];
        timer.remove = id => removed.push(id);
        await controller.reroll([0]);
        expect(removed).toEqual([]);
    });

    it('stop() disconnects every setting it listens to', () => {
        controller.start();
        controller.stop();
        expect(settings.handlers.size).toBe(0);
    });

    it('ignoring an image keeps the images on the other monitors', async () => {
        monitors = TWO;
        settings.values['last-layout'] = signature(TWO);
        settings.values.current = ['/pics/a.jpg', '/pics/b.jpg'];
        controller.start();
        await controller.ignore(0);
        expect(calls.compose.at(-1)[4]).toEqual([null, '/pics/b.jpg']);
    });

    it('does nothing for a forced refresh without monitors', async () => {
        monitors = [];
        controller.start();
        await controller.refresh();
        expect(calls.compose).toEqual([]);
        expect(logs).toEqual([]);
    });

    it('stays quiet when a cancelled check fails', async () => {
        const slow = deferred();
        composeImpl = () => slow.promise;
        controller.start();
        const first = controller.refresh();
        await null;
        await null;
        controller.stop();
        slow.reject(new Error('stopped'));
        await first;
        expect(logs).toEqual([]);
    });

    it('rerolls every monitor when the stored images do not match the monitor count', async () => {
        monitors = TWO;
        settings.values['last-layout'] = signature(TWO);
        settings.values.current = ['/pics/a.jpg'];
        controller.start();
        await controller.reroll([1]);
        expect(calls.compose[0][4]).toEqual([]);
    });

    it('an old check finishing late does not forget a newer reroll', async () => {
        monitors = [mon(0), mon(1920), mon(3840)];
        settings.values['last-layout'] = signature(monitors);
        settings.values.current = ['/pics/a.jpg', '/pics/b.jpg', '/pics/c.jpg'];
        const pending = [];
        const realCompose = composeImpl;
        composeImpl = () => {
            const d = deferred();
            pending.push(d);
            return d.promise;
        };
        controller.start();
        const first = controller.reroll([0]);
        await null;
        const second = controller.reroll([1]);
        await null;
        // The first (cancelled) check ends while the second still runs.
        pending[0].resolve({used: [], skipped: []});
        await first;
        composeImpl = realCompose;
        const third = controller.reroll([2]);
        pending[1].resolve({used: [], skipped: []});
        await second;
        await third;
        expect(calls.compose.at(-1)[4]).toEqual([null, null, null]);
    });

    it('a reroll during a full refresh stays a full refresh', async () => {
        monitors = TWO;
        settings.values['last-layout'] = signature(TWO);
        settings.values.current = ['/pics/a.jpg', '/pics/b.jpg'];
        controller.start();
        const full = controller.refresh();
        await controller.reroll([1]);
        await full;
        expect(calls.compose.at(-1)[4]).toEqual([]);
    });

    it('does not list an image twice when ignoring it again', async () => {
        monitors = TWO;
        settings.values['last-layout'] = signature(TWO);
        settings.values.current = ['/pics/a.jpg', '/pics/b.jpg'];
        settings.values.ignored = ['/pics/a.jpg'];
        controller.start();
        await controller.ignore(0);
        expect(settings.values.ignored).toEqual(['/pics/a.jpg']);
    });

    it('stop removes a pending check and cancels a running one', async () => {
        controller.start();
        controller.stop();
        expect(timer.pending.size).toBe(0);
        controller.stop();
    });
});

describe('glibTimer', () => {
    it('runs the callback once after the delay', async () => {
        let ran = 0;
        await new Promise(resolve => glibTimer.add(10, () => {
            ran++;
            resolve();
        }));
        await new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 30, () => {
            resolve();
            return GLib.SOURCE_REMOVE;
        }));
        expect(ran).toBe(1);
    });

    it('can be removed before it fires', async () => {
        let ran = false;
        glibTimer.remove(glibTimer.add(10, () => {
            ran = true;
        }));
        await new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 30, () => {
            resolve();
            return GLib.SOURCE_REMOVE;
        }));
        expect(ran).toBeFalsy();
    });
});
