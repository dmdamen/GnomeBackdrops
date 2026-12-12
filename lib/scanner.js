import Gio from 'gi://Gio';

Gio._promisify(Gio.File.prototype, 'enumerate_children_async');
Gio._promisify(Gio.FileEnumerator.prototype, 'next_files_async');
Gio._promisify(Gio.FileEnumerator.prototype, 'close_async');

const ATTRS = 'standard::name,standard::type,standard::is-hidden,standard::fast-content-type';

/**
 * Paths of all images in `dir` (and its subfolders when `recursive`), skipping
 * hidden files and folders. Rejects when `dir` cannot be read.
 */
export async function listImages(dir, recursive, cancellable = null) {
    const out = [];
    const file = Gio.File.new_for_path(dir);
    const en = await file.enumerate_children_async(ATTRS, Gio.FileQueryInfoFlags.NONE,
        0, cancellable);
    try {
        for (;;) {
            const infos = await en.next_files_async(100, 0, cancellable);
            if (infos.length === 0)
                break;
            for (const info of infos) {
                if (info.get_is_hidden())
                    continue;
                const path = file.get_child(info.get_name()).get_path();
                if (info.get_file_type() === Gio.FileType.DIRECTORY) {
                    if (recursive)
                        out.push(...await listImages(path, true, cancellable));
                } else if (info.get_attribute_string('standard::fast-content-type')?.startsWith('image/')) {
                    out.push(path);
                }
            }
        }
    } finally {
        await en.close_async(0, null);
    }
    return out;
}
