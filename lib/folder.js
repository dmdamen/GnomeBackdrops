import GLib from 'gi://GLib';

/** The XDG Pictures folder, or ~/Pictures when it is not configured. */
export function defaultFolder() {
    return GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES) ??
        GLib.build_filenamev([GLib.get_home_dir(), 'Pictures']);
}

/** The folder setting as a path; empty means the default folder. */
export function resolveFolder(value) {
    const v = value.trim();
    if (!v)
        return defaultFolder();
    return v.startsWith('~/') ? GLib.build_filenamev([GLib.get_home_dir(), v.slice(2)]) : v;
}
