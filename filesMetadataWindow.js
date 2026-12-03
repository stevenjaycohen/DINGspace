// SPDX-License-Identifier: GPL-3.0-only
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';

const APPLICATION_PATH = '/org/gnome/Nautilus';
const WINDOWS_PATH = `${APPLICATION_PATH}/window`;

/**
 * Keep Desktop's directory loaded in Files so its external drops can use the
 * same filesystem/deletion metadata as drags between browser windows. The
 * window stays hidden; Deskspace's GTK process still draws and owns the icons.
 *
 * Open cannot be retracted once Files receives it. If disable interrupts that
 * request, finish identifying and closing just its new window. Those cleanup
 * calls are bounded and addressed to the original bus owner, never a new Files
 * instance that might reuse the same window path.
 */
export class FilesMetadataWindow {
    constructor(cancellable = new Gio.Cancellable()) {
        this._cancellable = cancellable;
        this._owner = null;
        this._path = null;
        this._window = null;
        this._pending = null;
        this._nameWatch = 0;
        this._browserMapId = 0;
    }

    enable() {
        if (!this._pending)
            this._pending = this._open().catch(error => {
                if (!this._cancellable.is_cancelled())
                    console.warn(`Deskspace: Files metadata window unavailable: ${error.message}`);
                this._close();
            });
        return this._pending;
    }

    async _call(path, iface, method, parameters = null, cancellable = null) {
        const message = Gio.DBusMessage.new_method_call(this._owner ?? 'org.gnome.Nautilus', path, iface, method);
        if (parameters)
            message.set_body(parameters);
        const reply = await new Promise((resolve, reject) => Gio.DBus.session.send_message_with_reply(message,
            Gio.DBusSendMessageFlags.NONE, 5000, cancellable, (connection, result) => {
                try { resolve(connection.send_message_with_reply_finish(result)); } catch (error) { reject(error); }
            }));
        if (reply.get_message_type() === Gio.DBusMessageType.ERROR)
            throw new Error(`${method}: ${reply.get_body()?.deep_unpack()[0] ?? reply.get_error_name()}`);
        this._owner ??= reply.get_sender();
        return reply.get_body();
    }

    async _paths(cancellable = null) {
        const result = await this._call(WINDOWS_PATH, 'org.freedesktop.DBus.Introspectable', 'Introspect', null, cancellable);
        return (Gio.DBusNodeInfo.new_for_xml(result.deep_unpack()[0]).nodes ?? [])
            .map(node => `${WINDOWS_PATH}/${node.path}`);
    }

    async _open() {
        const before = new Set(await this._paths(this._cancellable));
        if (this._cancellable.is_cancelled())
            return;
        const desktop = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DESKTOP);
        if (!desktop)
            throw new Error('No Desktop directory is configured.');
        await this._call(APPLICATION_PATH, 'org.gtk.Application', 'Open',
            new GLib.Variant('(assa{sv})', [[Gio.File.new_for_path(desktop).get_uri()], 'new-window', {}]));
        const created = (await this._paths()).filter(path => !before.has(path));
        this._path = await this._identifyPath(created, Gio.File.new_for_path(desktop).get_uri());
        if (this._cancellable.is_cancelled()) {
            this._close();
            return;
        }
        const window = await this._waitForWindow();
        if (this._cancellable.is_cancelled()) {
            this._close();
            return;
        }
        this._window = window;
        window._deskspaceMetadataHelper = true;
        window.hide_from_window_list();
        // Shell ignores sticky windows for dynamic-workspace retention. Our own
        // policies also exclude this helper explicitly from occupancy counts.
        window.stick();
        window.inhibit_mapped();
        window.connectObject('unmanaged', () => {
            delete window._deskspaceMetadataHelper;
            window.disconnectObject(this);
            this._window = null;
            this._path = null;
            this._pending = null;
        }, this);
        if (!this._browserMapId) {
            this._browserMapId = global.window_manager.connect('map', (_manager, actor) => {
                const browser = actor.meta_window;
                if (!this._cancellable.is_cancelled() && !this._pending &&
                    browser.get_gtk_unique_bus_name() === this._owner &&
                    browser.get_gtk_application_id() === 'org.gnome.Nautilus' && !browser.skip_taskbar)
                    this.enable();
            });
        }
        if (!this._nameWatch) {
            this._nameWatch = Gio.bus_watch_name_on_connection(Gio.DBus.session, 'org.gnome.Nautilus', Gio.BusNameWatcherFlags.NONE,
                (_connection, _name, owner) => {
                    if (owner === this._owner || this._cancellable.is_cancelled())
                        return;
                    const pending = this._pending;
                    Promise.resolve(pending).then(() => {
                        if (this._cancellable.is_cancelled() || this._pending !== pending)
                            return;
                        this._close();
                        this._owner = owner;
                        this._pending = null;
                        this.enable();
                    });
                }, () => {});
        }
    }

    async _identifyPath(created, targetUri, cancellable = null) {
        if (created.length === 1)
            return created[0];
        // A browser can open concurrently when Files restarts. Wait for every
        // new window's folder mapping before deciding which one is our helper.
        const deadline = GLib.get_monotonic_time() + 5000000;
        while (created.length && GLib.get_monotonic_time() < deadline) {
            if (cancellable?.is_cancelled())
                throw new Error('Files window request was cancelled.');
            const result = await this._call('/org/freedesktop/FileManager1', 'org.freedesktop.DBus.Properties', 'Get',
                new GLib.Variant('(ss)', ['org.freedesktop.FileManager1', 'OpenWindowsWithLocations']), cancellable);
            const locations = result.deep_unpack()[0].deep_unpack();
            if (created.every(path => locations[path]?.length)) {
                const matching = created.filter(path => locations[path].length === 1 && locations[path][0] === targetUri);
                if (matching.length === 1)
                    return matching[0];
                break;
            }
            await new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
                resolve();
                return GLib.SOURCE_REMOVE;
            }));
        }
        throw new Error('Cannot identify a unique new folder window; Files windows were left untouched.');
    }

    _waitForWindow() {
        const find = () => global.get_window_actors().map(actor => actor.meta_window).find(window =>
            window.get_gtk_unique_bus_name() === this._owner && window.get_gtk_window_object_path() === this._path);
        const existing = find();
        if (existing)
            return Promise.resolve(existing);
        return new Promise((resolve, reject) => {
            let timeout = 0;
            let cancelled = 0;
            const finish = (window, error) => {
                global.window_manager.disconnectObject(this);
                if (timeout)
                    GLib.source_remove(timeout);
                if (cancelled)
                    GObject.signal_handler_disconnect(this._cancellable, cancelled);
                if (error)
                    reject(error);
                else
                    resolve(window);
            };
            global.window_manager.connectObject('map', () => {
                const window = find();
                if (window)
                    finish(window);
            }, this);
            cancelled = GObject.Object.prototype.connect.call(this._cancellable, 'cancelled', () =>
                finish(null, new Error('Files metadata window startup was cancelled.')));
            timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 5000, () => {
                timeout = 0;
                finish(null, new Error('Files metadata window did not appear within five seconds.'));
                return GLib.SOURCE_REMOVE;
            });
        });
    }

    _close() {
        const path = this._path;
        const window = this._window;
        this._path = null;
        this._window = null;
        window?.disconnectObject(this);
        if (!path)
            return;
        this._call(path, 'org.gtk.Actions', 'Activate',
            new GLib.Variant('(sava{sv})', ['close-current-view', [], {}])).catch(error => {
            console.warn(`Deskspace: could not close Files metadata window: ${error.message}`);
            // If Files refuses the close, leave this helper accessible to the user.
            if (window && global.get_window_actors().some(actor => actor.meta_window === window)) {
                delete window._deskspaceMetadataHelper;
                window.uninhibit_mapped();
                window.unstick();
                window.show_in_window_list();
            }
        });
    }

    disable() {
        if (this._browserMapId) {
            global.window_manager.disconnect(this._browserMapId);
            this._browserMapId = 0;
        }
        if (this._nameWatch) {
            Gio.bus_unwatch_name(this._nameWatch);
            this._nameWatch = 0;
        }
        this._cancellable.cancel();
        global.window_manager.disconnectObject(this);
        this._close();
    }
}

/** Reuse the helper's bus-owner/path handshake without enabling a hidden window. */
export async function openFilesWindow(uri, cancellable) {
    const request = new FilesMetadataWindow(cancellable);
    const before = new Set(await request._paths(cancellable));
    await request._call(APPLICATION_PATH, 'org.gtk.Application', 'Open',
        new GLib.Variant('(assa{sv})', [[uri], 'new-window', {}]), cancellable);
    const created = (await request._paths(cancellable)).filter(path => !before.has(path));
    request._path = await request._identifyPath(created, uri, cancellable);
    // This is a user-requested browser: disabling cancels placement, but must
    // leave the browser open rather than applying the hidden helper's cleanup.
    return request._waitForWindow();
}
