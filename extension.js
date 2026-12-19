// Backdrops: a new background image per monitor whenever the layout changes.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import Soup from 'gi://Soup?version=3.0';
import {Controller} from './lib/controller.js';
import {Downloader, soupFetch} from './lib/downloader.js';
import {thumbnailUri} from './lib/thumbnails.js';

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
        this._session = new Soup.Session({user_agent: 'Backdrops', timeout: 60});
        this._downloader = new Downloader({settings: this._settings, fetch: soupFetch(this._session)});
        this._downloader.start();
    }

    disable() {
        this._previews?.cancel();
        this._settingsIds.forEach(id => this._settings.disconnect(id));
        this._indicator.destroy();
        this._indicator = null;
        Main.layoutManager.disconnect(this._monitorsChangedId);
        this._controller.stop();
        this._controller = null;
        this._downloader.stop();
        this._downloader = null;
        this._session.abort();
        this._session = null;
        this._settings = null;
    }

    _buildIndicator() {
        this._indicator = new PanelMenu.Button(0.0, this.metadata.name, false);
        this._indicator.add_child(new St.Icon({
            icon_name: 'preferences-desktop-wallpaper-symbolic',
            style_class: 'system-status-icon',
        }));
        const menu = this._indicator.menu;

        // The image on each monitor, left to right.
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
        this._previews?.cancel();
        this._previews = new Gio.Cancellable();
        this._current.removeAll();
        this._settings.get_strv('current').forEach((path, index) =>
            this._current.addMenuItem(this._imageItem(path, index)));
    }

    // A preview of the image on monitor `index`, with buttons to reroll or ignore it.
    // Clicking the row opens the image.
    _imageItem(path, index) {
        const name = GLib.path_get_basename(path);
        const item = new PopupMenu.PopupBaseMenuItem();
        const preview = new St.Widget({style: 'width: 128px; height: 72px; border-radius: 6px;'});
        item.add_child(preview);
        thumbnailUri(path, this._previews).then(thumb => {
            preview.style += `background-image: url("${thumb.replace(/["\\]/g, '\\$&')}"); background-size: cover;`;
        }).catch(e => {
            if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                console.warn(`Backdrops: no preview for ${path}: ${e.message}`);
        });
        item.accessible_name = name;
        item.add_child(new St.Widget({x_expand: true}));
        item.add_child(this._iconButton('view-refresh-symbolic', 'New image',
            () => this._controller.reroll([index])));
        item.add_child(this._iconButton('action-unavailable-symbolic', 'Never show this image again',
            () => this._controller.ignore(index)));
        item.connect('activate', () => {
            try {
                const uri = Gio.File.new_for_path(path).get_uri();
                Gio.AppInfo.launch_default_for_uri(uri, global.create_app_launch_context(0, -1));
            } catch (e) {
                Main.notifyError(`Could not open ${name}`, e.message);
            }
        });
        return item;
    }

    // Keeps the menu open so several monitors can be changed in a row.
    _iconButton(iconName, text, action) {
        const button = new St.Button({
            style_class: 'button',
            style: 'padding: 6px; border-radius: 99px;',
            accessible_name: text,
            can_focus: true,
            track_hover: true,
            y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({icon_name: iconName, icon_size: 16}),
        });
        button.connect('clicked', action);
        this._addTooltip(button, text);
        return button;
    }

    // St has no tooltips; show a dash-style label below `actor` while it is hovered or focused.
    _addTooltip(actor, text) {
        const tooltip = new St.Label({style_class: 'dash-label', text, visible: false});
        Main.uiGroup.add_child(tooltip);
        const update = () => {
            tooltip.visible = actor.mapped && (actor.hover || actor.has_key_focus());
            if (!tooltip.visible)
                return;
            Main.uiGroup.set_child_above_sibling(tooltip, null);
            const [x, y] = actor.get_transformed_position();
            const [, natWidth] = tooltip.get_preferred_width(-1);
            const monitor = Main.layoutManager.findMonitorForActor(actor);
            const left = Math.max(monitor.x, Math.min(x + (actor.width - natWidth) / 2,
                monitor.x + monitor.width - natWidth));
            tooltip.set_position(Math.round(left), Math.round(y + actor.height + 6));
        };
        actor.connect('notify::hover', update);
        actor.connect('notify::mapped', update);
        actor.connect('key-focus-in', update);
        actor.connect('key-focus-out', update);
        actor.connect('destroy', () => tooltip.destroy());
    }

    // Only offered when an interval is set.
    _updateTimed() {
        const minutes = this._settings.get_uint('interval');
        this._timed.visible = minutes > 0;
        this._timed.label.text = `Change Every ${minutes} Minute${minutes === 1 ? '' : 's'}`;
        this._timed.setToggleState(!this._settings.get_boolean('paused'));
    }
}
