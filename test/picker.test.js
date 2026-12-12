import {describe, it, expect} from './harness.js';
import {shuffle} from '../lib/picker.js';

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
