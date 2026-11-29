// SPDX-License-Identifier: GPL-3.0-only
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const DESKTOP_APP_ID = 'com.stevenjaycohen.deskspace.desktop';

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
