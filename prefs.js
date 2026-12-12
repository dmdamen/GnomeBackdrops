import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import {resolveFolder} from './lib/folder.js';

Gio._promisify(Gtk.FileDialog.prototype, 'select_folder');
Gio._promisify(Gio.File.prototype, 'read_async');
Gio._promisify(GdkPixbuf.Pixbuf, 'new_from_stream_at_scale_async', 'new_from_stream_finish');

export default class BackdropsPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup({
            title: 'Images',
            description: 'Each monitor gets a new image from this folder when the screen layout changes.',
        });

        const folderRow = new Adw.ActionRow({title: 'Folder'});
        const reset = new Gtk.Button({
            icon_name: 'edit-undo-symbolic',
            tooltip_text: 'Use the Pictures folder',
            valign: Gtk.Align.CENTER,
            css_classes: ['flat'],
        });
        const choose = new Gtk.Button({label: 'Choose…', valign: Gtk.Align.CENTER});
        folderRow.add_suffix(reset);
        folderRow.add_suffix(choose);

        const update = () => {
            folderRow.subtitle = resolveFolder(settings.get_string('folder'));
            reset.visible = settings.get_string('folder') !== '';
        };
        settings.connect('changed::folder', update);
        update();

        reset.connect('clicked', () => settings.reset('folder'));
        choose.connect('clicked', async () => {
            const dialog = new Gtk.FileDialog({
                title: 'Choose Image Folder',
                initial_folder: Gio.File.new_for_path(resolveFolder(settings.get_string('folder'))),
            });
            try {
                const folder = await dialog.select_folder(window, null);
                settings.set_string('folder', folder.get_path());
            } catch (e) {
                if (!e.matches(Gtk.DialogError, Gtk.DialogError.DISMISSED))
                    console.error(`Backdrops: ${e.message}`);
            }
        });

        const recursive = new Adw.SwitchRow({
            title: 'Include subfolders',
            subtitle: 'Also use images from folders inside this folder',
        });
        settings.bind('recursive', recursive, 'active', Gio.SettingsBindFlags.DEFAULT);

        const interval = new Adw.SpinRow({
            title: 'Change every (minutes)',
            subtitle: 'Also get new images after this many minutes; 0 means only on layout changes',
            adjustment: new Gtk.Adjustment({lower: 0, upper: 1440, step_increment: 5, page_increment: 60}),
        });
        settings.bind('interval', interval, 'value', Gio.SettingsBindFlags.DEFAULT);

        group.add(folderRow);
        group.add(recursive);
        group.add(interval);
        page.add(group);
        page.add(this._ignoredGroup(settings));
        window.add(page);
    }

    // The ignore list as a wrapping grid of thumbnails, each with a button to use it again.
    _ignoredGroup(settings) {
        const restoreAll = new Gtk.Button({
            label: 'Restore All',
            valign: Gtk.Align.CENTER,
            css_classes: ['flat'],
        });
        restoreAll.connect('clicked', () => settings.reset('ignored'));
        const group = new Adw.PreferencesGroup({
            title: 'Ignored Images',
            description: 'Images you chose to ignore from the top bar menu; they are never used.',
            header_suffix: restoreAll,
        });
        const empty = new Gtk.Label({label: 'No ignored images', xalign: 0, css_classes: ['dim-label']});
        const grid = new Gtk.FlowBox({
            selection_mode: Gtk.SelectionMode.NONE,
            homogeneous: true,
            min_children_per_line: 3,
            max_children_per_line: 4,
            column_spacing: 12,
            row_spacing: 12,
        });
        group.add(empty);
        group.add(grid);

        let cancel = null;
        const update = () => {
            cancel?.cancel();
            cancel = new Gio.Cancellable();
            grid.remove_all();
            const ignored = settings.get_strv('ignored');
            empty.visible = ignored.length === 0;
            grid.visible = restoreAll.visible = ignored.length > 0;
            ignored.forEach(path => grid.append(this._thumbnail(settings, path, cancel)));
        };
        settings.connect('changed::ignored', update);
        update();
        return group;
    }

    // A preview of `path`, loaded scaled down in the background, with a restore button.
    _thumbnail(settings, path, cancel) {
        const name = GLib.path_get_basename(path);
        const picture = new Gtk.Picture({
            content_fit: Gtk.ContentFit.COVER,
            width_request: THUMB_WIDTH,
            height_request: THUMB_HEIGHT,
            alternative_text: name,
            css_classes: ['card'],
            overflow: Gtk.Overflow.HIDDEN,
        });
        const restore = new Gtk.Button({
            icon_name: 'edit-undo-symbolic',
            tooltip_text: 'Use this image again',
            halign: Gtk.Align.END,
            valign: Gtk.Align.START,
            margin_top: 6,
            margin_end: 6,
            css_classes: ['osd', 'circular'],
        });
        restore.update_property([Gtk.AccessibleProperty.LABEL], [`Use ${name} again`]);
        restore.connect('clicked', () => settings.set_strv('ignored',
            settings.get_strv('ignored').filter(p => p !== path)));
        const overlay = new Gtk.Overlay({child: picture, tooltip_text: path});
        overlay.add_overlay(restore);

        loadThumbnail(path, cancel)
            .then(pixbuf => picture.set_paintable(Gdk.Texture.new_for_pixbuf(pixbuf)))
            .catch(e => {
                if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    return;
                // Missing or unreadable: show an icon so the entry can still be restored.
                picture.set_paintable(Gtk.IconTheme.get_for_display(picture.get_display())
                    .lookup_icon('image-missing-symbolic', null, 32, 1, Gtk.TextDirection.NONE, 0));
                picture.content_fit = Gtk.ContentFit.SCALE_DOWN;
            });
        return new Gtk.AspectFrame({child: overlay, ratio: 16 / 9, obey_child: false});
    }
}

const THUMB_WIDTH = 128;
const THUMB_HEIGHT = 72;

// Decodes `path` at thumbnail size so large wallpapers don't block or bloat the window.
async function loadThumbnail(path, cancel) {
    const stream = await Gio.File.new_for_path(path).read_async(GLib.PRIORITY_DEFAULT, cancel);
    try {
        return await GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(
            stream, THUMB_WIDTH * 2, THUMB_HEIGHT * 2, true, cancel);
    } finally {
        stream.close(null);
    }
}
