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

export const SOURCES = [{
    id: 'bing',
    name: 'Bing',
    // The last 8 images of the day.
    url: 'https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8',
    parse: parseBing,
}];
