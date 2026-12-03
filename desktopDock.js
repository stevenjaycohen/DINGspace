// SPDX-License-Identifier: GPL-3.0-only
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import Gettext from 'gettext';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as ExtensionUtils from 'resource:///org/gnome/shell/extensions/extension.js';
import * as FilesWindows from './filesMetadataWindow.js';

const DESKTOP_APP_ID = 'com.stevenjaycohen.deskspace.desktop';
const _ = Gettext.domain('deskspace').gettext;

/**
 * Keep Desktop as the Files dock entry's normal activation target. Shell's
 * native activation can choose the sticky, inhibited metadata helper instead.
 * This GNOME 51 adapter watches native dash delegates and releases every hook
 * on disable. New Window Here records the selected workspace before launching;
 * the browser is matched by its Nautilus bus owner/path, not its title.
 */
export class FilesDockActivation {
    constructor() {
        this._icons = new Map();
        this._menus = new Map();
        this._requests = new Set();
        this._mapped = new WeakSet();
        this._injections = new ExtensionUtils.InjectionManager();
    }

    enable() {
        // Register before workspace policies so an explicit Here request can
        // defer first-browser placement until its exact window is identified.
        global.window_manager.connectObject('map', (_manager, actor) => this._onMap(actor.meta_window), this);
        this._box = Main.overview.dash?._box;
        if (!this._box) {
            console.warn('Deskspace: native dash unavailable; Files desktop activation hook skipped');
            return;
        }
        this._box.connectObject(
            'child-added', () => this._sync(),
            'child-removed', () => this._sync(),
            'destroy', () => {
                this._box = null;
                this._sync();
            }, this);
        Main.overview.connectObject('showing', () => this._sync(), this);
        this._sync();
    }

    _sync() {
        const icons = new Set((this._box?.get_children() ?? [])
            .map(item => item.child?._delegate)
            .filter(icon => icon?.app?.get_id() === 'org.gnome.Nautilus.desktop'));
        for (const icon of this._icons.keys()) {
            if (!icons.has(icon))
                this._forget(icon);
        }
        for (const icon of icons) {
            if (this._icons.has(icon))
                continue;
            // Run after AppIcon's default handler, which may select the helper.
            const id = icon.connect_after('clicked', (_icon, button) => {
                const event = Clutter.get_current_event();
                if ((button && button !== Clutter.BUTTON_PRIMARY) ||
                    ((event?.get_state() ?? 0) & Clutter.ModifierType.CONTROL_MASK))
                    return;
                const desktop = icon.app.get_windows().find(window =>
                    window.customJS_ding?._desktopConfigured && window.get_title() === 'Deskspace');
                if (desktop) {
                    Main.activateWindow(desktop, undefined, 0);
                    Main.overview.hide();
                }
            });
            this._icons.set(icon, id);
            icon.connectObject('destroy', () => this._forget(icon),
                'menu-state-changed', (_icon, open) => {
                    if (open)
                        this._configureMenu(icon);
                }, this);
        }
    }

    _configureMenu(icon) {
        const menu = icon._menu;
        const actions = icon.app.app_info?.list_actions() ?? [];
        const index = actions.indexOf('new-window');
        const item = index >= 0 ? menu?._actionSection?._getMenuItems()[index] : menu?._newWindowItem;
        if (!item || this._menus.has(item))
            return;
        this._menus.set(item, {icon, label: item.label.text});
        item.label.text = _('New Window Here');
        this._injections.overrideMethod(item, 'activate', () => () => {
            menu._animateLaunch();
            this._openHere();
            menu.close();
            Main.overview.hide();
        });
        item.connectObject('destroy', () => this._restoreMenu(item, false), this);
    }

    _restoreMenu(item, restoreLabel = true) {
        const record = this._menus.get(item);
        if (!record)
            return;
        this._menus.delete(item);
        this._injections.restoreMethod(item, 'activate');
        if (restoreLabel && item.label.text === _('New Window Here'))
            item.label.text = record.label;
        item.disconnectObject(this);
    }

    _onMap(window) {
        if (window.get_gtk_application_id() !== 'org.gnome.Nautilus')
            return;
        this._mapped.add(window);
        const requests = [...this._requests].filter(request => !request.existing.has(window));
        if (!requests.length)
            return;
        const pending = Promise.all(requests.map(request => request.promise)).then(windows => windows.includes(window));
        window._deskspaceNewWindowHerePending = pending;
        pending.then(() => {
            if (window._deskspaceNewWindowHerePending === pending)
                delete window._deskspaceNewWindowHerePending;
        });
    }

    _openHere() {
        const previous = [...this._requests].pop()?.promise;
        const request = {cancellable: new Gio.Cancellable(),
            workspace: global.workspace_manager.get_active_workspace(),
            existing: new Set(global.get_window_actors().map(actor => actor.get_meta_window()))};
        request.promise = (async () => {
            await previous;
            if (request.cancellable.is_cancelled())
                return null;
            const uri = Gio.File.new_for_path(GLib.get_home_dir()).get_uri();
            const window = await FilesWindows.openFilesWindow(uri, request.cancellable);
            await this._waitForMap(window, request);
            if (request.cancellable.is_cancelled())
                return null;
            if (request.workspace.index() < 0)
                throw new Error('The selected workspace no longer exists.');
            window.unmaximize();
            window.change_workspace(request.workspace);
            Main.activateWindow(window, undefined, request.workspace.index());
            return window;
        })().catch(error => {
            if (!request.cancellable.is_cancelled())
                Main.notifyError(_('Cannot open Files here'), error.message);
            return null;
        });
        this._requests.add(request);
        request.promise.then(() => this._requests.delete(request));
        return request.promise;
    }

    _waitForMap(window, request) {
        if (request.cancellable.is_cancelled())
            return Promise.reject(new Error('Files window placement was cancelled.'));
        if (this._mapped.has(window))
            return Promise.resolve();
        return new Promise((resolve, reject) => {
            let timeout = 0;
            const finish = error => {
                global.window_manager.disconnect(mapped);
                window.disconnect(unmanaged);
                if (timeout)
                    GLib.source_remove(timeout);
                request.cancelWait = null;
                if (error)
                    reject(error);
                else
                    resolve();
            };
            const mapped = global.window_manager.connect('map', (_manager, actor) => {
                if (actor.meta_window === window)
                    finish();
            });
            const unmanaged = window.connect('unmanaged', () => finish(new Error('Files window closed before mapping.')));
            request.cancelWait = () => finish(new Error('Files window placement was cancelled.'));
            timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 5000, () => {
                timeout = 0;
                finish(new Error('Files window did not map within five seconds.'));
                return GLib.SOURCE_REMOVE;
            });
        });
    }

    _forget(icon) {
        const id = this._icons.get(icon);
        if (id === undefined)
            return;
        this._icons.delete(icon);
        for (const [item, record] of this._menus) {
            if (record.icon === icon)
                this._restoreMenu(item);
        }
        icon.disconnect(id);
        icon.disconnectObject(this);
    }

    disable() {
        for (const request of this._requests) {
            request.cancellable.cancel();
            request.cancelWait?.();
        }
        global.window_manager.disconnectObject(this);
        Main.overview.disconnectObject(this);
        this._box?.disconnectObject(this);
        for (const icon of this._icons.keys())
            this._forget(icon);
        this._injections.clear();
        this._box = null;
    }
}

/**
 * Hide Deskspace's dash item without changing the identity used by Alt-Tab.
 * This GNOME 51 adapter reads private dash children, delegates, and the separator;
 * recheck their structure when porting Shell. disable() restores tracked visibility.
 */
export class DesktopDock {
    constructor() {
        this._hidden = new Map();
        this._pendingId = 0;
    }

    enable() {
        this._dash = Main.overview.dash;
        this._box = this._dash?._box;
        if (!this._box) {
            console.warn('Deskspace: native dash unavailable; dock icon filtering skipped');
            return;
        }
        this._box.connectObject(
            'child-added', () => this._queueSync(),
            'child-removed', () => this._queueSync(),
            'destroy', () => {
                this._box = null;
                this._dash = null;
            }, this);
        Main.overview.connectObject('showing', () => this._queueSync(), this);
        this._sync();
    }

    _queueSync() {
        if (this._pendingId)
            return;
        this._pendingId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._pendingId = 0;
            this._sync();
            return GLib.SOURCE_REMOVE;
        });
    }

    _sync() {
        if (!this._box)
            return;
        const children = this._box.get_children();
        for (const item of children) {
            if (item.child?._delegate?.app?.get_id() === DESKTOP_APP_ID)
                this._hide(item);
        }

        // Avoid leaving an empty running-app section when Desktop is its only item.
        const separator = this._dash._separator;
        const index = children.indexOf(separator);
        if (index >= 0) {
            const hasApp = items => items.some(item =>
                item.visible && !item.animatingOut && item.child?._delegate?.app);
            if (hasApp(children.slice(0, index)) && hasApp(children.slice(index + 1)))
                this._restore(separator);
            else
                this._hide(separator);
        }
    }

    _hide(actor) {
        if (!this._hidden.has(actor)) {
            this._hidden.set(actor, actor.visible);
            actor.connectObject(
                'notify::visible', () => {
                    if (actor.visible)
                        actor.hide();
                },
                'destroy', () => this._hidden.delete(actor), this);
        }
        actor.hide();
    }

    _restore(actor) {
        if (!this._hidden.has(actor))
            return;
        const visible = this._hidden.get(actor);
        this._hidden.delete(actor);
        actor.disconnectObject(this);
        actor.visible = visible;
    }

    disable() {
        Main.overview.disconnectObject(this);
        this._box?.disconnectObject(this);
        if (this._pendingId) {
            GLib.source_remove(this._pendingId);
            this._pendingId = 0;
        }
        for (const actor of this._hidden.keys())
            this._restore(actor);
        this._box = null;
        this._dash = null;
    }
}
