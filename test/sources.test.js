import {describe, it, expect} from './harness.js';
import {parseBing, parseWallhaven, SOURCES} from '../lib/sources.js';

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
            {urlbase: '/th?id=OHR.A_B&x=1'},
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

});

describe('parseWallhaven', () => {
    const path = id => `https://w.wallhaven.cc/full/${id.slice(0, 2)}/wallhaven-${id}.jpg`;

    it('turns each result into its full-size url and file name', () => {
        const json = JSON.stringify({data: [
            {id: '21j38m', path: 'https://w.wallhaven.cc/full/21/wallhaven-21j38m.jpg'},
            {id: 'rqwpmj', path: 'https://w.wallhaven.cc/full/rq/wallhaven-rqwpmj.png'},
        ]});
        expect(parseWallhaven(json)).toEqual([
            {url: 'https://w.wallhaven.cc/full/21/wallhaven-21j38m.jpg', filename: 'wallhaven-21j38m.jpg'},
            {url: 'https://w.wallhaven.cc/full/rq/wallhaven-rqwpmj.png', filename: 'wallhaven-rqwpmj.png'},
        ]);
    });

    it('drops entries that could point elsewhere or escape the folder', () => {
        const json = JSON.stringify({data: [
            {path: 'https://evil.example/full/ab/wallhaven-ab12cd.jpg'},
            {path: 'http://w.wallhaven.cc/full/ab/wallhaven-ab12cd.jpg'},
            {path: 'https://w.wallhaven.cc/full/ab/../wallhaven-ab12cd.jpg'},
            {path: 'https://w.wallhaven.cc/full/ab/wallhaven-ab12cd.jpg/../../x.jpg'},
            {path: 'https://w.wallhaven.cc/full/ab/wallhaven-ab12cd.gif'},
            {path: 'xhttps://w.wallhaven.cc/full/ab/wallhaven-ab12cd.jpg'},
            {path: 42},
            null,
            {},
        ]});
        expect(parseWallhaven(json)).toEqual([]);
    });

    it('keeps at most 8 images', () => {
        const ids = Array.from({length: 24}, (_, i) => `ab${i}`);
        const json = JSON.stringify({data: ids.map(id => ({path: path(id)}))});
        expect(parseWallhaven(json).map(e => e.url)).toEqual(ids.slice(0, 8).map(path));
    });

    it('returns nothing when the response has no result list', () => {
        expect(parseWallhaven('{}')).toEqual([]);
        expect(parseWallhaven('null')).toEqual([]);
    });

    it('rejects a response that is not JSON', () => {
        expect(() => parseWallhaven('<html>')).toThrow();
    });
});

describe('SOURCES', () => {
    it('registers Bing and Wallhaven', () => {
        expect(SOURCES.map(s => [s.id, s.name])).toEqual([['bing', 'Bing'], ['wallhaven', 'Wallhaven']]);
        expect(SOURCES[0].url).toBe('https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8');
        expect(SOURCES[1].url).toBe('https://wallhaven.cc/api/v1/search?categories=100&purity=100&atleast=3840x2160&ratios=landscape&sorting=toplist&topRange=1M');
    });
});
