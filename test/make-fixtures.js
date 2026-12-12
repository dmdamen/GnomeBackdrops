// Writes a few gradient wallpapers to the folder given as argument (smoke test / screenshots).
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';
import System from 'system';

const [dir] = ARGV;
const W = 960, H = 540;
const palettes = [
    [[20, 30, 90], [230, 110, 60]],
    [[10, 80, 70], [200, 220, 120]],
    [[70, 20, 90], [240, 150, 200]],
    [[15, 50, 110], [120, 200, 240]],
];
GLib.mkdir_with_parents(dir, 0o755);
palettes.forEach(([a, b], n) => {
    const px = new Uint8Array(W * H * 3);
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const t = (x / W + y / H) / 2;
            const glow = Math.max(0, 1 - Math.hypot(x - W * 0.7, y - H * 0.35) / (H * 0.6)) * 0.35;
            for (let c = 0; c < 3; c++)
                px[(y * W + x) * 3 + c] = Math.min(255, a[c] + (b[c] - a[c]) * t + 255 * glow);
        }
    }
    const pb = GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(px), GdkPixbuf.Colorspace.RGB, false, 8, W, H, W * 3);
    pb.savev(`${dir}/gradient-${n + 1}.png`, 'png', [], []);
});
System.exit(0);
