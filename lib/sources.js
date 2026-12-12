// Online wallpaper sources. Each one saves its images to a subfolder of the
// image folder named after the source.

// Bing's urlbase looks like /th?id=OHR.SomeName_EN-US1234567890. Only this
// shape is accepted, so a response can never name a file outside the folder.
const BING_URLBASE = /^\/th\?id=OHR\.([A-Za-z0-9-]+)_[A-Za-z0-9-]+$/;

/** Bing's image archive JSON as [{url, filename}], skipping unexpected entries. */
export function parseBing(text) {
    const images = JSON.parse(text)?.images;
    if (!Array.isArray(images))
        return [];
    return images.flatMap(image => {
        const match = BING_URLBASE.exec(image?.urlbase ?? '');
        // Named without the market suffix, so an image Bing shows again is not saved twice.
        return match ? [{url: `https://www.bing.com${image.urlbase}_UHD.jpg`, filename: `${match[1]}.jpg`}] : [];
    });
}

// Wallhaven's full-size image paths look like
// https://w.wallhaven.cc/full/ab/wallhaven-ab12cd.jpg; anything else is skipped.
const WALLHAVEN_PATH = /^https:\/\/w\.wallhaven\.cc\/full\/[a-z0-9]{2}\/(wallhaven-[a-z0-9]+\.(?:jpg|png))$/;
const WALLHAVEN_MAX = 8;

/** Wallhaven's search JSON as [{url, filename}] for the first few valid results. */
export function parseWallhaven(text) {
    const data = JSON.parse(text)?.data;
    if (!Array.isArray(data))
        return [];
    return data.flatMap(wallpaper => {
        const match = WALLHAVEN_PATH.exec(wallpaper?.path ?? '');
        return match ? [{url: wallpaper.path, filename: match[1]}] : [];
    }).slice(0, WALLHAVEN_MAX);
}

export const SOURCES = [{
    id: 'bing',
    name: 'Bing',
    // The last 8 images of the day.
    url: 'https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8',
    parse: parseBing,
}, {
    id: 'wallhaven',
    name: 'Wallhaven',
    // Safe-for-work general wallpapers of at least 4K, the month's most popular first.
    url: 'https://wallhaven.cc/api/v1/search?categories=100&purity=100&atleast=3840x2160&ratios=landscape&sorting=toplist&topRange=1M',
    parse: parseWallhaven,
}];
