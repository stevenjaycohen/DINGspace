// SPDX-License-Identifier: GPL-3.0-only
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export class DesktopFade {
    constructor(waitForOverview = () => false, durationSeconds = () => 2.5) {
        this._actors = new Map();
        this._windows = new Set();
        this._waitForOverview = waitForOverview;
        this._durationSeconds = durationSeconds;
    }

    enable() {
        this._startedAt = Date.now();
        // Do not animate windows that were already mapped before this was enabled.
        this._mapped = new WeakSet(global.get_window_actors());
        global.window_group.connectObject('child-added', (_group, actor) => this._prepare(actor), this);
        global.display.connectObject('window-created', (_display, window) => this._watchWindow(window), this);
        Main.overview.connectObject('hidden', () => {
            for (const [actor, phase] of this._actors) {
                if (phase === 'waiting')
                    this._fade(actor);
            }
        }, this);
        global.window_manager.connectObject('map', (_manager, actor) => {
            if (actor.meta_window?.customJS_ding)
                this._trace(actor, 'map received (after Shell handler)');
            this._mapped.add(actor);
            if (!this._actors.has(actor))
                return;
            actor.opacity = 0;
            const waiting = [...this._actors.values()].includes('waiting');
            if (Main.overview.visible && (this._waitForOverview() || waiting)) {
                this._actors.set(actor, 'waiting');
                this._trace(actor, 'waiting for Overview to hide');
            } else {
                this._fade(actor);
            }
        }, this);
        global.window_manager.connectObject('size-change', (_manager, actor, change) => {
            if (this._actors.has(actor))
                this._trace(actor, `size-change ${change} (after Shell handler)`);
        }, this);
    }

    _watchWindow(window) {
        // The Wayland toplevel can exist before GTK sends its Desktop title.
        // Only observe windows already authenticated by DINGspace's manager.
        if (!window.customJS_ding || this._windows.has(window))
            return;
        this._windows.add(window);
        console.log(`DINGspace fade: +${Date.now() - this._startedAt}ms owned window created; configured=${window.customJS_ding._desktopConfigured}`);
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
        this._trace(actor, `fade requested (${duration}ms)`);
        // Shell's ease() helper honours the system animation setting.
        actor.ease({
            opacity: 255,
            duration,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onStopped: () => {
                this._trace(actor, 'fade stopped');
                if (this._actors.delete(actor))
                    actor.disconnectObject(this);
            },
        });
    }

    _prepare(actor) {
        if (!actor?.meta_window?.customJS_ding?._desktopConfigured ||
            this._mapped.has(actor) || this._actors.has(actor))
            return;
        this._trace(actor, 'preparing; requesting skipNextEffect');
        // This skips the next effect, which might be a resize before map.
        Main.wm.skipNextEffect(actor);
        actor.opacity = 0;
        this._actors.set(actor, 'prepared');
        this._trace(actor, 'prepared and transparent');
        actor.connectObject('destroy', () => this._actors.delete(actor), this);
    }

    _trace(actor, event) {
        const id = actor.meta_window?.get_stable_sequence?.() ?? '?';
        console.log(`DINGspace fade: +${Date.now() - this._startedAt}ms surface=${id} ${event}; phase=${this._actors.get(actor) ?? 'unprepared'} opacity=${actor.opacity} scale=${actor.scale_x},${actor.scale_y} overview=${Main.overview.visible}`);
    }

    disable() {
        global.window_group.disconnectObject(this);
        global.display.disconnectObject(this);
        global.window_manager.disconnectObject(this);
        Main.overview.disconnectObject(this);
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
