// Gnome Backdrops: a new background image per monitor whenever the layout changes.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {Controller} from './lib/controller.js';

export default class BackdropsExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._controller = new Controller({
            monitors: () => Main.layoutManager.monitors,
            settings: this._settings,
            background: new Gio.Settings({schema_id: 'org.gnome.desktop.background'}),
            dataDir: GLib.build_filenamev([GLib.get_user_data_dir(), this.uuid]),
        });
        this._monitorsChangedId = Main.layoutManager.connect('monitors-changed',
            () => this._controller.monitorsChanged());
        this._buildIndicator();
        // Also catches layout changes made while the extension was off (logout, lock screen).
        this._controller.start();
    }

    disable() {
        this._settingsIds.forEach(id => this._settings.disconnect(id));
        this._indicator.destroy();
        this._indicator = null;
        Main.layoutManager.disconnect(this._monitorsChangedId);
        this._controller.stop();
        this._controller = null;
        this._settings = null;
    }

    _buildIndicator() {
        this._indicator = new PanelMenu.Button(0.0, this.metadata.name, false);
        this._indicator.add_child(new St.Icon({
            icon_name: 'preferences-desktop-wallpaper-symbolic',
            style_class: 'system-status-icon',
        }));
        const menu = this._indicator.menu;

        // The image on each monitor, left to right; click to open it.
        this._current = new PopupMenu.PopupMenuSection();
        menu.addMenuItem(this._current);
        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        menu.addAction('New Backgrounds', () => this._controller.refresh());
        this._timed = new PopupMenu.PopupSwitchMenuItem('Timed Changes', false);
        this._timed.connect('toggled', (_item, on) => this._settings.set_boolean('paused', !on));
        menu.addMenuItem(this._timed);
        menu.addAction('Settings', () => this.openPreferences());

        this._settingsIds = [
            this._settings.connect('changed::current', () => this._updateCurrent()),
            this._settings.connect('changed::interval', () => this._updateTimed()),
            this._settings.connect('changed::paused', () => this._updateTimed()),
        ];
        this._updateCurrent();
        this._updateTimed();
        Main.panel.addToStatusArea(this.uuid, this._indicator);
    }

    _updateCurrent() {
        this._current.removeAll();
        for (const path of this._settings.get_strv('current')) {
            this._current.addAction(GLib.path_get_basename(path), () => {
                try {
                    Gio.AppInfo.launch_default_for_uri(Gio.File.new_for_path(path).get_uri(),
                        global.create_app_launch_context(0, -1));
                } catch (e) {
                    Main.notifyError(`Could not open ${GLib.path_get_basename(path)}`, e.message);
                }
            });
        }
    }

    // Only offered when an interval is set.
    _updateTimed() {
        const minutes = this._settings.get_uint('interval');
        this._timed.visible = minutes > 0;
        this._timed.label.text = `Change Every ${minutes} Minute${minutes === 1 ? '' : 's'}`;
        this._timed.setToggleState(!this._settings.get_boolean('paused'));
    }
}
