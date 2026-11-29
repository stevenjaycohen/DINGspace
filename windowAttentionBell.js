// SPDX-License-Identifier: GPL-3.0-only
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

/**
 * Request one bell per window-attention episode without taking focus or deleting
 * Shell's notification. Keep the normal banner when sound cannot be requested.
 * disable() disconnects tracked sources/windows and cancels pending sound requests.
 */
export class WindowAttentionBell {
    constructor() {
        this._sources = new Set();
        this._windows = new Map();
    }

    enable() {
        this._warned = false;
        this._cancellable = new Gio.Cancellable();
        this._bellSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.wm.preferences'});
        Main.messageTray.connectObject('source-added', (_tray, source) => this._watchSource(source), this);
    }

    _watchSource(source) {
        // GNOME 51-specific adapter: this non-exported source represents only
        // window-demands-attention and window-marked-urgent notifications.
        // Leave Shell's handlers, methods, and all other notification sources alone.
        // On Shell updates, recheck this source shape and notification signal ordering.
        if (source.constructor.name !== 'WindowAttentionSource')
            return;

        const window = source._window;
        if (!(window instanceof Meta.Window)) {
            if (!this._warned) {
                console.warn('Deskspace: unknown attention source; keeping normal notification banners');
                this._warned = true;
            }
            return;
        }

        this._sources.add(source);
        source.connectObject(
            'notification-added', (_source, notification) => this._notificationAdded(source, window, notification),
            'destroy', () => {
                source.disconnectObject(this);
                this._sources.delete(source);
            }, this);
    }

    _notificationAdded(source, window, notification) {
        if (notification.source !== source || notification.urgency !== MessageTray.Urgency.NORMAL)
            return;

        // Keep the normal banner when sound is disabled, including during an
        // existing attention episode. A muted request must not consume a bell.
        if (!source.policy.enableSound || !this._bellSettings.get_boolean('audible-bell'))
            return;

        // Source emits notification-added before notification-request-banner.
        // LOW suppresses only this banner without acknowledging or deleting the
        // notification. Shell still owns its list entry and activation callback.
        notification.urgency = MessageTray.Urgency.LOW;
        if (window.has_focus() || window.is_skip_taskbar())
            return;

        if (this._windows.has(window))
            return;

        this._windows.set(window, true);
        window.connectObject(
            'notify::demands-attention', () => this._attentionChanged(window),
            'notify::urgent', () => this._attentionChanged(window),
            'focus', () => this._forgetWindow(window),
            'unmanaged', () => this._forgetWindow(window), this);

        try {
            global.display.get_sound_player().play_from_theme(
                'bell-window-system', 'Window is ready', this._cancellable);
        } catch (error) {
            // If sound playback cannot be requested, retain the normal banner.
            notification.urgency = MessageTray.Urgency.NORMAL;
            this._forgetWindow(window);
            if (!this._warned) {
                console.warn(`Deskspace: unable to play attention bell: ${error.message}`);
                this._warned = true;
            }
        }
    }

    _attentionChanged(window) {
        if (!window.demands_attention && !window.urgent)
            this._forgetWindow(window);
    }

    _forgetWindow(window) {
        window.disconnectObject(this);
        this._windows.delete(window);
    }

    disable() {
        Main.messageTray.disconnectObject(this);
        for (const source of this._sources)
            source.disconnectObject(this);
        this._sources.clear();
        for (const window of this._windows.keys())
            window.disconnectObject(this);
        this._windows.clear();
        this._cancellable?.cancel();
        this._cancellable = null;
        this._bellSettings = null;
    }
}
