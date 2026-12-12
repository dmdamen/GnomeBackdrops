import {describe, it, expect} from './harness.js';
import {parseBing, SOURCES} from '../lib/sources.js';

describe('parseBing', () => {
    it('turns each image into a UHD url and a market-independent filename', () => {
        const json = JSON.stringify({images: [
            {urlbase: '/th?id=OHR.FoxCubs_EN-US1234567890', title: 'x'},
            {urlbase: '/th?id=OHR.Snowy-Peak_NL-NL0987'},
        ]});
        expect(parseBing(json)).toEqual([
            {url: 'https://www.bing.com/th?id=OHR.FoxCubs_EN-US1234567890_UHD.jpg', filename: 'FoxCubs.jpg'},
            {url: 'https://www.bing.com/th?id=OHR.Snowy-Peak_NL-NL0987_UHD.jpg', filename: 'Snowy-Peak.jpg'},
        ]);
    });

    it('drops entries that could point elsewhere or escape the folder', () => {
        const json = JSON.stringify({images: [
            {urlbase: '/th?id=OHR.../../etc_EN-US1'},
            {urlbase: '//evil.example/th?id=OHR.A_B'},
            {urlbase: '/th?id=OHR.A/B_EN-US1'},
            {urlbase: 42},
            null,
            {},
        ]});
        expect(parseBing(json)).toEqual([]);
    });

    it('returns nothing when the response has no image list', () => {
        expect(parseBing('{}')).toEqual([]);
        expect(parseBing('null')).toEqual([]);
    });

    it('rejects a response that is not JSON', () => {
        expect(() => parseBing('<html>')).toThrow();
    });

    it('registers Bing as a source', () => {
        expect(SOURCES.map(s => [s.id, s.name])).toEqual([['bing', 'Bing']]);
    });
});
