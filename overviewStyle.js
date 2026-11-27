// SPDX-License-Identifier: GPL-3.0-only
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {WindowPreview} from 'resource:///org/gnome/shell/ui/windowPreview.js';

// GTK paints its own background; style the existing native preview for its shadow.
export class OverviewStyle {
    constructor(onChanged) {
        this._onChanged = onChanged;
        this._active = false;
        this._actors = new Set();
        this._styles = new Map();
    }

    get active() {
        return this._active;
    }

    enable() {
        Main.overview.connectObject(
            'showing', () => this._setActive(true),
            'hiding', () => this._setActive(false),
            'hidden', () => this._setActive(false), this);
        this._setActive(Main.overview.visible);
    }

    _setActive(active) {
        if (this._active === active)
            return;
        this._active = active;
        if (active) {
            const root = Main.layoutManager.overviewGroup;
            if (root)
                this._watchTree(root);
        } else {
            for (const actor of this._actors)
                actor.disconnectObject(this);
            this._actors.clear();
            for (const actor of this._styles.keys())
                this._restoreStyle(actor);
        }
        this._onChanged(active);
    }

    _watchTree(actor) {
        if (this._actors.has(actor))
            return;
        this._actors.add(actor);
        actor.connectObject(
            'child-added', (_parent, child) => this._watchTree(child),
            'child-removed', (_parent, child) => this._unwatchTree(child),
            'destroy', () => this._unwatchTree(actor), this);
        if (actor instanceof WindowPreview && actor.metaWindow?.customJS_ding?._desktopConfigured) {
            const original = actor.get_style();
            const shadow = (original ? `${original}; ` : '') +
                'border-radius: 12px; box-shadow: 0 4px 16px 2px rgba(0,0,0,0.45);';
            this._styles.set(actor, {original, shadow});
            actor.set_style(shadow);
        }
        for (const child of actor.get_children())
            this._watchTree(child);
    }

    _unwatchTree(actor) {
        if (!this._actors.delete(actor))
            return;
        actor.disconnectObject(this);
        this._restoreStyle(actor);
        for (const child of actor.get_children())
            this._unwatchTree(child);
    }

    _restoreStyle(actor) {
        const record = this._styles.get(actor);
        if (!record)
            return;
        this._styles.delete(actor);
        if (actor.get_style() === record.shadow)
            actor.set_style(record.original);
    }

    disable() {
        Main.overview.disconnectObject(this);
        this._setActive(false);
    }
}
