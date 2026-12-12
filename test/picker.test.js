import {describe, it, expect} from './harness.js';
import {shuffle, pickOrder, nextShown} from '../lib/picker.js';

describe('shuffle', () => {
    it('returns a new array with the same items', () => {
        const list = ['a', 'b', 'c', 'd'];
        const out = shuffle(list);
        expect(out === list).toBeFalsy();
        expect([...out].sort()).toEqual(list);
        expect(list).toEqual(['a', 'b', 'c', 'd']);
    });

    it('uses the given random source (Fisher-Yates)', () => {
        // rng always 0: each step swaps index i with 0.
        expect(shuffle(['a', 'b', 'c'], () => 0)).toEqual(['b', 'c', 'a']);
        // rng just below 1: each step keeps i in place.
        expect(shuffle(['a', 'b', 'c'], () => 0.999)).toEqual(['a', 'b', 'c']);
    });

    it('handles empty lists', () => {
        expect(shuffle([])).toEqual([]);
    });
});

describe('pickOrder', () => {
    const rev = list => [...list].reverse();

    it('puts images not shown yet first, each group shuffled', () => {
        expect(pickOrder(['a', 'b', 'c', 'd'], ['a', 'c'], rev)).toEqual(['d', 'b', 'c', 'a']);
    });

    it('ignores shown images that are no longer in the folder', () => {
        expect(pickOrder(['a', 'b'], ['x'], rev)).toEqual(['b', 'a']);
    });
});

describe('nextShown', () => {
    it('adds the tried images', () => {
        expect(nextShown(['a', 'b', 'c', 'd'], ['a'], ['b', 'c'])).toEqual(['a', 'b', 'c']);
    });

    it('forgets images that are no longer in the folder', () => {
        expect(nextShown(['a', 'b', 'c'], ['x', 'a'], ['b'])).toEqual(['a', 'b']);
    });

    it('starts a new round once every image has been shown', () => {
        expect(nextShown(['a', 'b', 'c'], ['a'], ['b', 'c'])).toEqual([]);
    });

    it('counts images reused from the old round as shown in the new one', () => {
        // Two monitors, one unshown image left: c is new, a is reused.
        expect(nextShown(['a', 'b', 'c'], ['a', 'b'], ['c', 'a'])).toEqual(['a']);
    });
});
