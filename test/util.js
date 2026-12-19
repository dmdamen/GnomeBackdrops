// Test helpers: temp dirs and generated fixture images.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';

/** How many files this process has open (to catch streams that are never closed). */
export function openFds() {
    const en = Gio.File.new_for_path('/proc/self/fd').enumerate_children('standard::name', 0, null);
    let n = 0;
    while (en.next_file(null))
        n++;
    en.close(null);
    return n;
}

export function tempDir() {
    return GLib.dir_make_tmp('backdrops-test-XXXXXX');
}

export function rmrf(path) {
    GLib.spawn_command_line_sync(`rm -rf ${GLib.shell_quote(path)}`);
}

export function write(path, text = '') {
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755);
    GLib.file_set_contents(path, text);
}

/** Writes a solid-colour image; rgba like 0xff0000ff. */
export function writeImage(path, width, height, rgba, type = 'png') {
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755);
    const pb = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, false, 8, width, height);
    pb.fill(rgba);
    pb.savev(path, type, [], []);
    return path;
}

/** [r, g, b] of one pixel. */
export function pixel(pixbuf, x, y) {
    const bytes = pixbuf.get_pixels();
    const i = y * pixbuf.get_rowstride() + x * pixbuf.get_n_channels();
    return [bytes[i], bytes[i + 1], bytes[i + 2]];
}
