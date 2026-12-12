// "Zoom" placement: scale an image so it covers a rect, centred, cropping the overflow.

/**
 * @param {number} srcW source image width
 * @param {number} srcH source image height
 * @param {{x: number, y: number, width: number, height: number}} rect target area on the canvas
 * @returns {{scale: number, offsetX: number, offsetY: number}} arguments for GdkPixbuf.Pixbuf.scale
 */
export function coverPlacement(srcW, srcH, rect) {
    const scale = Math.max(rect.width / srcW, rect.height / srcH);
    return {
        scale,
        offsetX: rect.x - (srcW * scale - rect.width) / 2,
        offsetY: rect.y - (srcH * scale - rect.height) / 2,
    };
}
