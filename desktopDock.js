// SPDX-License-Identifier: GPL-3.0-only
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const DESKTOP_APP_ID = 'com.stevenjaycohen.deskspace.desktop';

/**
 * Keep Desktop as the Files dock entry's normal activation target. Shell's
 * native activation can choose the sticky, inhibited metadata helper instead.
 * This GNOME 51 adapter watches native dash delegates and releases every hook
 * on disable; window grouping and the icon's New Window actions stay native.
 */
export class FilesDockActivation {
    constructor() {
        this._icons = new Map();
    }

    enable() {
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
            icon.connectObject('destroy', () => this._forget(icon), this);
        }
    }

    _forget(icon) {
        const id = this._icons.get(icon);
        if (id === undefined)
            return;
        this._icons.delete(icon);
        icon.disconnect(id);
        icon.disconnectObject(this);
    }

    disable() {
        Main.overview.disconnectObject(this);
        this._box?.disconnectObject(this);
        for (const icon of this._icons.keys())
            this._forget(icon);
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
