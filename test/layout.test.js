import {describe, it, expect} from './harness.js';
import {signature, canvasPlan} from '../lib/layout.js';

const mon = (x, y, width, height, geometry_scale = 1) => ({x, y, width, height, geometry_scale});

describe('signature', () => {
    it('is empty for no monitors', () => {
        expect(signature([])).toBe('');
    });

    it('describes each monitor in a stable order', () => {
        const a = signature([mon(1920, 0, 2560, 1440), mon(0, 0, 1920, 1080)]);
        const b = signature([mon(0, 0, 1920, 1080), mon(1920, 0, 2560, 1440)]);
        expect(a).toBe('1920x1080+0+0@1;2560x1440+1920+0@1');
        expect(b).toBe(a);
    });

    it('orders monitors in a column from top to bottom', () => {
        expect(signature([mon(0, 1080, 1920, 1080), mon(0, 2160, 1920, 1080), mon(0, 0, 1920, 1080)]))
            .toBe('1920x1080+0+0@1;1920x1080+0+1080@1;1920x1080+0+2160@1');
    });

    it('differs when the monitor count or geometry changes', () => {
        const one = signature([mon(0, 0, 1920, 1080)]);
        const two = signature([mon(0, 0, 1920, 1080), mon(1920, 0, 1920, 1080)]);
        const moved = signature([mon(0, 0, 1920, 1080), mon(0, 1080, 1920, 1080)]);
        const scaled = signature([mon(0, 0, 1920, 1080, 2)]);
        expect(new Set([one, two, moved, scaled]).size).toBe(4);
    });
});

describe('canvasPlan', () => {
    it('covers a single monitor', () => {
        expect(canvasPlan([mon(0, 0, 1920, 1080)])).toEqual({
            width: 1920, height: 1080,
            rects: [{x: 0, y: 0, width: 1920, height: 1080}],
        });
    });

    it('shifts a layout that starts below the origin up to zero', () => {
        expect(canvasPlan([mon(0, 100, 1920, 1080), mon(1920, 300, 1920, 1080)]).rects.map(r => r.y)).toEqual([0, 200]);
    });

    it('spans the bounding box and shifts negative origins to zero', () => {
        const plan = canvasPlan([mon(-1920, 200, 1920, 1080), mon(0, 0, 2560, 1440)]);
        expect(plan).toEqual({
            width: 4480, height: 1440,
            rects: [
                {x: 0, y: 200, width: 1920, height: 1080},
                {x: 1920, y: 0, width: 2560, height: 1440},
            ],
        });
    });

    it('multiplies by the highest scale factor to stay sharp on HiDPI', () => {
        const plan = canvasPlan([mon(0, 0, 1280, 720, 2), mon(1280, 0, 1920, 1080, 1)]);
        expect(plan).toEqual({
            width: 6400, height: 2160,
            rects: [
                {x: 0, y: 0, width: 2560, height: 1440},
                {x: 2560, y: 0, width: 3840, height: 2160},
            ],
        });
    });

    it('rounds fractional scales to whole pixels', () => {
        expect(canvasPlan([mon(0, 0, 1001, 501, 1.5)])).toEqual({
            width: 1502, height: 752,
            rects: [{x: 0, y: 0, width: 1502, height: 752}],
        });
    });
});
