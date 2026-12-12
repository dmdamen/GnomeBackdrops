import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import {resolveFolder} from './lib/folder.js';
import {loadThumbnail} from './lib/thumbnails.js';
import {SOURCES} from './lib/sources.js';
import {INTERVAL_HOURS} from './lib/downloader.js';

Gio._promisify(Gtk.FileDialog.prototype, 'select_folder');

export default class BackdropsPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        // Adwaita pads every flowboxchild by 3px, which insets the thumbnail grid from
        // the boxed list above it and widens the gaps between thumbnails.
        const css = new Gtk.CssProvider();
        css.load_from_string('.thumbnails > flowboxchild { padding: 0; }');
        Gtk.StyleContext.add_provider_for_display(window.get_display(), css,
            Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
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

        const interval = new Adw.SpinRow({
            title: 'Change every (minutes)',
            subtitle: 'Also get new images after this many minutes; 0 means only on layout changes',
            adjustment: new Gtk.Adjustment({lower: 0, upper: 1440, step_increment: 5, page_increment: 60}),
        });
        settings.bind('interval', interval, 'value', Gio.SettingsBindFlags.DEFAULT);

        const oneAtATime = new Adw.SwitchRow({
            title: 'One monitor at a time',
            subtitle: 'Each interval changes only the next monitor, in turn',
        });
        settings.bind('one-at-a-time', oneAtATime, 'active', Gio.SettingsBindFlags.DEFAULT);

        group.add(folderRow);
        group.add(interval);
        group.add(oneAtATime);
        page.add(group);
        page.add(this._sourcesGroup(settings));
        page.add(this._ignoredGroup(window, settings));
        window.add(page);
        // Tall enough to show both rows of MAX_INLINE ignored thumbnails without scrolling.
        window.default_height = 680;
    }

    // A switch per online source; its images are saved to a subfolder of the image folder.
    _sourcesGroup(settings) {
        const downloadNow = new Gtk.Button({
            label: 'Download Now',
            valign: Gtk.Align.CENTER,
            css_classes: ['flat'],
        });
        // The extension downloads as soon as the stored time has passed.
        downloadNow.connect('clicked', () => settings.set_int64('next-download', 0));
        const group = new Adw.PreferencesGroup({title: 'Online Sources', header_suffix: downloadNow});
        const updateNext = () => {
            const enabled = settings.get_strv('sources').length > 0;
            downloadNow.sensitive = enabled;
            const every = `New images are downloaded every ${INTERVAL_HOURS} hours.`;
            group.description = enabled ? `${every} Next download: ${nextDownload(settings.get_int64('next-download'))}.` : every;
        };
        settings.connect('changed::next-download', updateNext);
        settings.connect('changed::sources', updateNext);
        updateNext();
        for (const source of SOURCES) {
            const row = new Adw.SwitchRow({title: source.name});
            const update = () => {
                row.active = settings.get_strv('sources').includes(source.id);
                const folder = GLib.build_filenamev([resolveFolder(settings.get_string('folder')), source.name]);
                row.subtitle = `Saves new images to ${folder}`;
            };
            row.connect('notify::active', () => {
                const enabled = settings.get_strv('sources');
                if (row.active === enabled.includes(source.id))
                    return;
                const others = enabled.filter(id => id !== source.id);
                settings.set_strv('sources', row.active ? [...others, source.id] : others);
            });
            settings.connect('changed::sources', update);
            settings.connect('changed::folder', update);
            update();
            group.add(row);
        }
        return group;
    }

    // The most recent ignored images as thumbnails, each with a button to use it again.
    // Longer lists are managed in a separate window.
    _ignoredGroup(window, settings) {
        const restoreAll = new Gtk.Button({
            label: 'Restore All',
            valign: Gtk.Align.CENTER,
            css_classes: ['flat'],
        });
        restoreAll.connect('clicked', () => settings.reset('ignored'));
        const showAll = new Gtk.Button({valign: Gtk.Align.CENTER, css_classes: ['flat']});
        showAll.connect('clicked', () => this._showIgnoredWindow(window, settings));
        const suffix = new Gtk.Box();
        suffix.append(restoreAll);
        suffix.append(showAll);
        const group = new Adw.PreferencesGroup({
            title: 'Ignored Images',
            description: 'Images you chose to ignore from the top bar menu; they are never used.',
            header_suffix: suffix,
        });
        const empty = new Gtk.Label({label: 'No ignored images', xalign: 0, css_classes: ['dim-label']});
        const grid = this._thumbnailGrid(settings, {min: 3, max: 4});
        group.add(empty);
        group.add(grid.widget);

        const update = () => {
            const ignored = settings.get_strv('ignored');
            const many = ignored.length > MAX_INLINE;
            empty.visible = ignored.length === 0;
            grid.widget.visible = ignored.length > 0;
            restoreAll.visible = ignored.length > 0 && !many;
            showAll.visible = many;
            showAll.label = `Show All ${ignored.length}…`;
            grid.fill(ignored.slice(-MAX_INLINE));
        };
        settings.connect('changed::ignored', update);
        update();
        return group;
    }

    // A window with every ignored image; it closes once the list is empty.
    _showIgnoredWindow(parent, settings) {
        if (this._ignoredWindow) {
            this._ignoredWindow.present();
            return;
        }
        const restoreAll = new Gtk.Button({label: 'Restore All'});
        restoreAll.connect('clicked', () => settings.reset('ignored'));
        const header = new Adw.HeaderBar();
        header.pack_start(restoreAll);
        const grid = this._thumbnailGrid(settings, {min: 3, max: 6});
        grid.widget.margin_top = grid.widget.margin_bottom = 12;
        grid.widget.margin_start = grid.widget.margin_end = 12;
        const view = new Adw.ToolbarView({
            content: new Gtk.ScrolledWindow({
                hscrollbar_policy: Gtk.PolicyType.NEVER,
                child: new Adw.Clamp({maximum_size: 1000, child: grid.widget}),
            }),
        });
        view.add_top_bar(header);
        const win = new Adw.Window({
            title: 'Ignored Images',
            transient_for: parent,
            modal: true,
            default_width: 760,
            default_height: 560,
            content: view,
        });

        const update = () => {
            const ignored = settings.get_strv('ignored');
            if (ignored.length === 0)
                win.close();
            else
                grid.fill(ignored);
        };
        const id = settings.connect('changed::ignored', update);
        win.connect('close-request', () => {
            settings.disconnect(id);
            grid.fill([]);
            this._ignoredWindow = null;
            return false;
        });
        this._ignoredWindow = win;
        update();
        win.present();
    }

    // A wrapping grid of thumbnails. `fill(paths)` shows `paths` in order, keeping
    // thumbnails it already has and cancelling the loads of ones it drops.
    _thumbnailGrid(settings, {min, max}) {
        const widget = new Gtk.FlowBox({
            selection_mode: Gtk.SelectionMode.NONE,
            homogeneous: true,
            min_children_per_line: min,
            max_children_per_line: max,
            column_spacing: 12,
            row_spacing: 12,
            valign: Gtk.Align.START,
            css_classes: ['thumbnails'],
        });
        const items = new Map();
        const fill = paths => {
            const wanted = new Set(paths);
            for (const [path, item] of items) {
                if (!wanted.has(path)) {
                    item.cancel.cancel();
                    items.delete(path);
                }
            }
            widget.remove_all();
            for (const path of paths) {
                if (!items.has(path)) {
                    const cancel = new Gio.Cancellable();
                    const child = new Gtk.FlowBoxChild({child: this._thumbnail(settings, path, cancel)});
                    items.set(path, {child, cancel});
                }
                widget.append(items.get(path).child);
            }
        };
        return {widget, fill};
    }

    // A preview of `path`, loaded scaled down in the background, with a restore button.
    _thumbnail(settings, path, cancel) {
        const name = GLib.path_get_basename(path);
        const picture = new Gtk.Picture({
            content_fit: Gtk.ContentFit.COVER,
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
        const overlay = new Gtk.Overlay({child: picture});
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
        return new Adw.Bin({child: overlay, tooltip_text: path, layout_manager: new ThumbnailLayout()});
    }
}

// The settings page shows at most this many ignored images; more open a window.
const MAX_INLINE = 6;
const THUMB_WIDTH = 128;
const THUMB_HEIGHT = 72;

// Sizes a widget's child at 16:9 and at least THUMB_WIDTH wide, so grid rows get
// the right height on the first layout (Gtk.AspectFrame only constrains the
// allocation, not the requested height).
// When the next download happens, like "now", "today at 20:15" or "Sunday at 08:00".
function nextDownload(unixSeconds) {
    const now = GLib.DateTime.new_now_local();
    if (unixSeconds <= now.to_unix())
        return 'now';
    const next = GLib.DateTime.new_from_unix_local(unixSeconds);
    const today = next.get_ymd().join() === now.get_ymd().join();
    return `${today ? 'today' : next.format('%A')} at ${next.format('%H:%M')}`;
}

const ThumbnailLayout = GObject.registerClass(class ThumbnailLayout extends Gtk.LayoutManager {
    vfunc_get_request_mode() {
        return Gtk.SizeRequestMode.HEIGHT_FOR_WIDTH;
    }

    vfunc_measure(widget, orientation, forSize) {
        if (orientation === Gtk.Orientation.HORIZONTAL)
            return [THUMB_WIDTH, THUMB_WIDTH, -1, -1];
        const height = forSize < 0 ? THUMB_HEIGHT : Math.round(forSize * THUMB_HEIGHT / THUMB_WIDTH);
        return [height, height, -1, -1];
    }

    vfunc_allocate(widget, width, height, baseline) {
        widget.get_first_child()?.allocate(width, height, baseline, null);
    }
});
