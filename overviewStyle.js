// SPDX-License-Identifier: GPL-3.0-only
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {WindowPreview} from 'resource:///org/gnome/shell/ui/windowPreview.js';

/**
 * Give the native desktop preview a shadow while GTK paints its own background.
 * Restore saved styles only if they are still ours. Preview discovery depends on
 * Shell's actor tree, so recheck that layout and startup hiding when porting Shell.
 */
export class OverviewStyle {
    constructor(onChanged, hideStartupPreview = () => false) {
        this._onChanged = onChanged;
        this._hideStartupPreview = hideStartupPreview;
        this._active = false;
        this._actors = new Set();
        this._styles = new Map();
        this._hiddenPreviews = new Map();
        this._previewOwner = {};
    }

    get active() {
        return this._active;
    }

    enable() {
        this._suppressStartupPreviews = this._hideStartupPreview();
        Main.overview.connectObject(
            'showing', () => this._setActive(true),
            'hiding', () => this._setActive(false),
            'hidden', () => {
                this._setActive(false);
                this._restorePreviews();
                this._suppressStartupPreviews = false;
            }, this);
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
            if (this._suppressStartupPreviews && !this._hiddenPreviews.has(actor)) {
                this._hiddenPreviews.set(actor, actor.opacity);
                actor.opacity = 0;
                actor.connectObject('destroy', () => this._hiddenPreviews.delete(actor), this._previewOwner);
            }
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

    _restorePreviews() {
        for (const [actor, opacity] of this._hiddenPreviews) {
            actor.disconnectObject(this._previewOwner);
            actor.opacity = opacity;
        }
        this._hiddenPreviews.clear();
    }

    disable() {
        Main.overview.disconnectObject(this);
        this._setActive(false);
        this._restorePreviews();
    }
}
