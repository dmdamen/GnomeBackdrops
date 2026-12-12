import {describe, it, expect} from './harness.js';
import {coverPlacement} from '../lib/crop.js';

describe('coverPlacement', () => {
    it('scales a same-ratio image to fill the rect exactly', () => {
        expect(coverPlacement(3840, 2160, {x: 0, y: 0, width: 1920, height: 1080}))
            .toEqual({scale: 0.5, offsetX: 0, offsetY: 0});
    });

    it('crops the sides of a wide image and centres it', () => {
        // 4000x1000 into 1000x1000: scale 1, 3000 px overflow, 1500 each side.
        expect(coverPlacement(4000, 1000, {x: 0, y: 0, width: 1000, height: 1000}))
            .toEqual({scale: 1, offsetX: -1500, offsetY: 0});
    });

    it('crops top and bottom of a tall image and upscales small ones', () => {
        // 100x200 into 400x400: scale 4 -> 400x800, 400 overflow, 200 each side.
        expect(coverPlacement(100, 200, {x: 0, y: 0, width: 400, height: 400}))
            .toEqual({scale: 4, offsetX: 0, offsetY: -200});
    });

    it('offsets by the rect position on the canvas', () => {
        expect(coverPlacement(4000, 1000, {x: 1920, y: 100, width: 1000, height: 1000}))
            .toEqual({scale: 1, offsetX: 420, offsetY: 100});
    });
});
