import GLib from 'gi://GLib';
import {describe, it, expect} from './harness.js';
import {resolveFolder, defaultFolder} from '../lib/folder.js';

describe('resolveFolder', () => {
    it('returns the configured folder', () => {
        expect(resolveFolder('/data/walls')).toBe('/data/walls');
    });

    it('expands ~ to the home directory', () => {
        expect(resolveFolder('~/walls')).toBe(`${GLib.get_home_dir()}/walls`);
    });

    it('falls back to the default folder when empty', () => {
        expect(resolveFolder('')).toBe(defaultFolder());
        expect(resolveFolder('   ')).toBe(defaultFolder());
    });
});

describe('defaultFolder', () => {
    it('is the XDG Pictures folder, or ~/Pictures', () => {
        const xdg = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES);
        expect(defaultFolder()).toBe(xdg ?? `${GLib.get_home_dir()}/Pictures`);
    });
});
