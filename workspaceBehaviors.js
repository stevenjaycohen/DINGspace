// SPDX-License-Identifier: GPL-3.0-only
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';

import {MaximizeWorkspaceBehavior} from './maximizeWorkspace.js';
import {WindowAttentionBell} from './windowAttentionBell.js';
import {DesktopFade} from './desktopFade.js';

/**
 * Send the first Files browser to Deskspace when no browser windows are open.
 * Existing and later windows keep their placement; dialogs do not count as browsers.
 * Per-window tracking ends on unmanaged or when this behavior is disabled.
 */
export class FilesWorkspaceBehavior {
    constructor() {
        this._windows = new Set();
    }

    _isBrowser(window) {
        return window.get_window_type() === Meta.WindowType.NORMAL &&
            !window.customJS_ding?._desktopConfigured &&
            !window.skip_taskbar && !window.get_transient_for() &&
            (window.get_gtk_application_id?.() === 'org.gnome.Nautilus' ||
             window.get_wm_class?.() === 'org.gnome.Nautilus');
    }

    _track(window) {
        this._windows.add(window);
        window.connectObject('unmanaged', () => {
            this._windows.delete(window);
            window.disconnectObject(this);
        }, 'notify::skip-taskbar', () => {
            // The metadata helper can map before its new D-Bus path is known.
            // Once hidden, it must stop counting as an open browser window.
            if (window.skip_taskbar) {
                this._windows.delete(window);
                window.disconnectObject(this);
            }
        }, this);
    }

    enable() {
        // Existing browser windows, including minimized ones, keep their placement.
        for (const actor of global.get_window_actors()) {
            const window = actor.get_meta_window();
            if (this._isBrowser(window))
                this._track(window);
        }
        global.window_manager.connectObject('map', (_manager, actor) => {
            const window = actor.meta_window;
            if (!this._isBrowser(window) || this._windows.has(window))
                return;
            const first = this._windows.size === 0;
            this._track(window);
            const placeFirst = () => {
                if (!first || !this._windows.has(window))
                    return;
                window.change_workspace(global.workspace_manager.get_workspace_by_index(0));
                // Specify the workspace explicitly for secondary-monitor windows,
                // which may be sticky under GNOME's monitor configuration.
                Main.activateWindow(window, undefined, 0);
            };
            const pending = window._deskspaceNewWindowHerePending;
            if (pending)
                pending.then(here => { if (!here) placeFirst(); });
            else
                placeFirst();
        }, this);
    }

    disable() {
        global.window_manager.disconnectObject(this);
        for (const window of this._windows)
            window.disconnectObject(this);
        this._windows.clear();
    }
}

// Independent implementation of the behavior provided by fthx's
// Overview on empty workspace (installed version 2).
// https://github.com/fthx/overview-on-empty-workspace
/**
 * Offer Overview on an empty workspace after any workspace animation releases
 * its stage grab. Each queued check re-reads the active workspace; disable()
 * removes both the idle source and the temporary grab listener.
 */
export class EmptyWorkspaceOverviewBehavior {
    constructor() {
        this._pendingId = 0;
    }

    enable() {
        global.display.connectObject('window-left-monitor', () => this._queueOverview(), this);
        global.workspace_manager.connectObject('active-workspace-changed', () => this._queueOverview(), this);
    }

    _queueOverview() {
        global.stage.disconnectObject(this);
        if (this._pendingId)
            GLib.source_remove(this._pendingId);

        this._pendingId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._pendingId = 0;
            const workspace = global.workspace_manager.get_active_workspace();
            if (workspace && workspace.list_windows().every(window => window._deskspaceMetadataHelper) && !Main.overview.visible) {
                // A workspace animation owns a stage grab. Opening Overview before
                // it finishes can let Overview's adjustment select the old workspace.
                if (global.stage.is_grabbed) {
                    global.stage.connectObject('notify::is-grabbed', () => {
                        if (!global.stage.is_grabbed)
                            this._queueOverview();
                    }, this);
                } else {
                    Main.overview.show();
                }
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    disable() {
        global.stage.disconnectObject(this);
        global.display.disconnectObject(this);
        global.workspace_manager.disconnectObject(this);
        if (this._pendingId) {
            GLib.source_remove(this._pendingId);
            this._pendingId = 0;
        }
    }
}

/**
 * Own the optional Shell behaviors and sync them with the shared GSettings.
 * Yield overlapping features to their active standalone extensions. Each child
 * cleans up its own handlers; this owner disconnects settings and stops children.
 */
export class WorkspaceBehaviors {
    constructor(settings, startupViewPending = () => false) {
        this._settings = settings;
        this._components = [
            {
                key: 'maximize-windows-to-workspace',
                uuid: 'MaximizeWindowIntoNewWorkspace@kyleross.com',
                behavior: new MaximizeWorkspaceBehavior(settings),
                running: false,
            },
            {
                key: 'overview-on-empty-workspace',
                uuid: 'overview-on-empty-workspace@fthx',
                behavior: new EmptyWorkspaceOverviewBehavior(),
                running: false,
            },
            {
                key: 'window-attention-system-bell',
                uuid: 'windowIsReady_Remover@nunofarruca@gmail.com',
                behavior: new WindowAttentionBell(),
                running: false,
            },
            {
                key: 'open-files-on-desktop',
                behavior: new FilesWorkspaceBehavior(),
                running: false,
            },
            {
                key: 'desktop-fade-in',
                behavior: new DesktopFade(
                    () => settings.get_boolean('start-on-desktop') && startupViewPending()),
                running: false,
            },
        ];
        this._settingsIds = [];
    }

    enable() {
        if (Main.layoutManager._startingUp) {
            Main.layoutManager.connectObject('startup-complete', () => {
                Main.layoutManager.disconnectObject(this);
                this._sync();
            }, this);
        }
        for (const {key} of this._components)
            this._settingsIds.push(this._settings.connect(`changed::${key}`, () => this._sync()));

        Main.extensionManager.connectObject('extension-state-changed', (_manager, extension) => {
            if (this._components.some(component => component.uuid === extension.uuid))
                this._sync();
        }, this);
        this._sync();
    }

    _sync() {
        for (const component of this._components) {
            const standalone = component.uuid ? Main.extensionManager.lookup(component.uuid) : null;
            const standaloneActive = standalone &&
                [ExtensionState.ACTIVE, ExtensionState.ACTIVATING].includes(standalone.state);
            const enabled = component.enabled ? component.enabled() : this._settings.get_boolean(component.key);
            // Prepare the fade early; workspace policies still start when Shell is ready.
            const ready = !Main.layoutManager._startingUp || component.key === 'desktop-fade-in';
            const shouldRun = enabled && !standaloneActive && ready;
            if (shouldRun === component.running)
                continue;

            if (shouldRun)
                component.behavior.enable();
            else
                component.behavior.disable();
            component.running = shouldRun;
            console.debug(`Deskspace: ${component.key} ${shouldRun ? 'enabled' : 'disabled'}`);
        }
    }

    disable() {
        Main.layoutManager.disconnectObject(this);
        for (const id of this._settingsIds)
            this._settings.disconnect(id);
        this._settingsIds = [];
        Main.extensionManager.disconnectObject(this);
        for (const component of this._components) {
            if (component.running)
                component.behavior.disable();
            component.running = false;
        }
    }
}
