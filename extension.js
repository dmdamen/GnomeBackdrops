// Gnome Backdrops: a new background image per monitor whenever the layout changes.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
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
        // Also catches layout changes made while the extension was off (logout, lock screen).
        this._controller.start();
    }

    disable() {
        Main.layoutManager.disconnect(this._monitorsChangedId);
        this._controller.stop();
        this._controller = null;
    }
}
