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
        this._controller = new Controller({
            monitors: () => Main.layoutManager.monitors,
            settings: this.getSettings(),
            background: new Gio.Settings({schema_id: 'org.gnome.desktop.background'}),
            dataDir: GLib.build_filenamev([GLib.get_user_data_dir(), this.uuid]),
        });
        this._monitorsChangedId = Main.layoutManager.connect('monitors-changed',
            () => this._controller.monitorsChanged());

        this._indicator = new PanelMenu.Button(0.0, this.metadata.name, false);
        this._indicator.add_child(new St.Icon({
            icon_name: 'preferences-desktop-wallpaper-symbolic',
            style_class: 'system-status-icon',
        }));
        this._indicator.menu.addAction('New Backgrounds', () => this._controller.refresh());
        this._indicator.menu.addAction('Settings', () => this.openPreferences());
        Main.panel.addToStatusArea(this.uuid, this._indicator);

        // Also catches layout changes made while the extension was off (logout, lock screen).
        this._controller.start();
    }

    disable() {
        this._indicator.destroy();
        this._indicator = null;
        Main.layoutManager.disconnect(this._monitorsChangedId);
        this._controller.stop();
        this._controller = null;
    }
}
