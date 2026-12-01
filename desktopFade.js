// SPDX-License-Identifier: GPL-3.0-only
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

/**
 * Fade only newly mapped, authenticated desktop surfaces. GTK can be ready before
 * Shell finishes startup; hold opacity until then. When startup will leave Overview,
 * also wait for it to hide so the fade is visible on the desktop itself.
 * disable() stops owned opacity transitions and restores affected actors.
 */
export class DesktopFade {
    constructor(waitForOverview = () => false, durationSeconds = () => 2.5) {
        this._actors = new Map();
        this._windows = new Set();
        this._waitForOverview = waitForOverview;
        this._durationSeconds = durationSeconds;
    }

    enable() {
        // Do not animate windows that were already mapped before this was enabled.
        this._mapped = new WeakSet(global.get_window_actors());
        global.window_group.connectObject('child-added', (_group, actor) => this._prepare(actor), this);
        global.display.connectObject('window-created', (_display, window) => this._watchWindow(window), this);
        Main.overview.connectObject('hidden', () => {
            if (Main.layoutManager._startingUp)
                return;
            for (const [actor, phase] of this._actors) {
                if (phase === 'waiting')
                    this._fade(actor);
            }
        }, this);
        Main.layoutManager.connectObject('startup-complete', () => {
            for (const [actor, phase] of this._actors) {
                if (phase === 'startup' || (phase === 'waiting' && !Main.overview.visible))
                    this._fade(actor);
            }
        }, this);
        global.window_manager.connectObject('map', (_manager, actor) => {
            this._mapped.add(actor);
            if (!this._actors.has(actor))
                return;
            actor.opacity = 0;
            const waiting = [...this._actors.values()].includes('waiting');
            if (Main.layoutManager._startingUp) {
                this._actors.set(actor, this._waitForOverview() || waiting ? 'waiting' : 'startup');
            } else if (Main.overview.visible && (this._waitForOverview() || waiting)) {
                this._actors.set(actor, 'waiting');
            } else {
                this._fade(actor);
            }
        }, this);

    }

    _watchWindow(window) {
        // The Wayland toplevel can exist before GTK sends its Desktop title.
        // Only observe windows already authenticated by Deskspace's manager.
        if (!window.customJS_ding || this._windows.has(window))
            return;
        this._windows.add(window);
        window.connectObject(
            'notify::title', () => this._prepare(window.get_compositor_private()),
            'unmanaged', () => {
                this._windows.delete(window);
                window.disconnectObject(this);
            }, this);
        this._prepare(window.get_compositor_private());
    }

    _fade(actor) {
        this._actors.set(actor, 'fading');
        const duration = Math.round(this._durationSeconds() * 1000);
        // Shell's ease() helper honours the system animation setting.
        actor.ease({
            opacity: 255,
            duration,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onStopped: () => {
                if (this._actors.delete(actor))
                    actor.disconnectObject(this);
            },
        });
    }

    _prepare(actor) {
        if (!actor?.meta_window?.customJS_ding?._desktopConfigured ||
            this._mapped.has(actor) || this._actors.has(actor))
            return;
        // This skips the next effect, which might be a resize before map.
        Main.wm.skipNextEffect(actor);
        actor.opacity = 0;
        this._actors.set(actor, 'prepared');
        actor.connectObject('destroy', () => this._actors.delete(actor), this);
    }

    disable() {
        global.window_group.disconnectObject(this);
        global.display.disconnectObject(this);
        global.window_manager.disconnectObject(this);
        Main.overview.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        for (const window of this._windows)
            window.disconnectObject(this);
        this._windows.clear();
        for (const [actor, phase] of this._actors) {
            this._actors.delete(actor);
            actor.disconnectObject(this);
            if (phase === 'fading')
                actor.remove_transition('opacity');
            actor.opacity = 255;
        }
        this._mapped = null;
    }
}
