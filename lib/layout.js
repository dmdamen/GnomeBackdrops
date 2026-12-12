// Monitor layout helpers. Monitors are Main.layoutManager.monitors entries:
// {x, y, width, height, geometry_scale} in logical (stage) coordinates.

function sorted(monitors) {
    return [...monitors].sort((a, b) => a.x - b.x || a.y - b.y);
}

/** A string that changes whenever the number, size, position or scale of monitors changes. */
export function signature(monitors) {
    return sorted(monitors)
        .map(m => `${m.width}x${m.height}+${m.x}+${m.y}@${m.geometry_scale}`)
        .join(';');
}

/**
 * The combined wallpaper image: the bounding box of all monitors, in pixels of
 * the highest scale factor, with one rect per monitor (sorted like signature()).
 */
export function canvasPlan(monitors) {
    const list = sorted(monitors);
    const scale = Math.max(...list.map(m => m.geometry_scale));
    const minX = Math.min(...list.map(m => m.x));
    const minY = Math.min(...list.map(m => m.y));
    const px = v => Math.round(v * scale);
    const rects = list.map(m => ({
        x: px(m.x - minX), y: px(m.y - minY), width: px(m.width), height: px(m.height),
    }));
    return {
        width: Math.max(...rects.map(r => r.x + r.width)),
        height: Math.max(...rects.map(r => r.y + r.height)),
        rects,
    };
}
