import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import {resolveFolder} from './lib/folder.js';

Gio._promisify(Gtk.FileDialog.prototype, 'select_folder');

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
        window.add(page);
    }
}
