/** Fisher-Yates shuffle into a new array. */
export function shuffle(list, rng = Math.random) {
    const out = [...list];
    // Stryker disable next-line EqualityOperator: at i = 0 the element swaps with itself
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

/**
 * Candidate order for the next wallpaper: images not yet shown this round first,
 * then the rest, each group shuffled.
 */
export function pickOrder(files, shown, shuf = shuffle) {
    const seen = new Set(shown);
    return [...shuf(files.filter(f => !seen.has(f))), ...shuf(files.filter(f => seen.has(f)))];
}

/**
 * The shown list after `tried` (images used or skipped as unloadable) were tried.
 * Forgets images no longer in `files`. When every image has been shown, a new round
 * starts holding only the images that were reused from the old one.
 */
export function nextShown(files, shown, tried) {
    const all = new Set(files);
    const seen = new Set(shown.filter(f => all.has(f)));
    const reused = new Set(tried.filter(f => seen.has(f)));
    tried.forEach(f => seen.add(f));
    return seen.size >= all.size ? [...reused] : [...seen];
}
