/* Emulate X11WindowType
 *
 * Copyright (C) 2020 Sergio Costas (rastersoft@gmail.com)
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, version 3 of the License.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */
// SPDX-License-Identifier: GPL-3.0-only
'use strict';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';


class ManageWindow {
    /* Keep desktop surfaces on workspace 1, and interpret the inherited title
       hints for other owned windows. One trailing space means @!H; two mean
       @!HTD, where T requests the top of the stack and D requests all workspaces.
    */

    constructor(window, waylandClient, X11Emulator) {
        this._waylandClient = waylandClient;
        this._X11Emulator = X11Emulator;
        this._window = window;
        this._signalIDs = [];
        this.windowUnmanaged = false;
        this._keepAtTop = false;
        this._showInAllDesktops = false;
        this._desktopConfigured = false;
        this._mappingInhibited = false;
        this._syncingWorkspace = false;
        // This signal is disconnected in `disable`, when `clearWindow()` is
        // called for each window to remove everything added.
        this._signalIDs.push(window.connect('notify::title', () => {
            this._parseTitle();
        }));
        this._parseTitle();
    }

    _moveIntoPlace() {
        if (this._moveIntoPlaceID)
            GLib.source_remove(this._moveIntoPlaceID);

        this._moveIntoPlaceID = GLib.timeout_add(GLib.PRIORITY_LOW, 250, () => {
            // move_frame can emit position-changed and queue the next move.
            // Clear this source first so we retain that new source for cleanup.
            this._moveIntoPlaceID = 0;
            if (this._fixed && (this._x !== null) && (this._y !== null))
                this._window.move_frame(true, this._x, this._y);

            return GLib.SOURCE_REMOVE;
        });
    }

    refreshWindowPosition() {
        this._parseTitle();
        this.syncWorkspace();
    }

    syncWorkspace() {
        if (!this._desktopConfigured || this._syncingWorkspace)
            return;

        this._syncingWorkspace = true;
        try {
            const workspace = this._X11Emulator.desktopWorkspace;
            const active = global.workspace_manager.get_active_workspace();
            // Secondary-monitor windows can be implicitly sticky. Unstick cannot
            // override workspaces-only-on-primary; inhibit the entire surface.
            const inhibit = this._window.is_on_all_workspaces() && active !== workspace;
            if (inhibit && !this._mappingInhibited) {
                this._window.inhibit_mapped();
                this._mappingInhibited = true;
            }
            this._window.unstick();
            if (this._window.get_workspace() !== workspace)
                this._window.change_workspace(workspace);
            if ((!this._window.is_on_all_workspaces() || active === workspace) && this._mappingInhibited) {
                this._window.uninhibit_mapped();
                this._mappingInhibited = false;
            }
        } finally {
            this._syncingWorkspace = false;
        }
    }

    _configureDesktop() {
        if (this._desktopConfigured)
            return;

        // DESKTOP is always sticky in Mutter, including on Wayland. NORMAL
        // gives Shell native workspace membership and transition handling.
        this._window.set_type(Meta.WindowType.NORMAL);
        // Keep one native Alt-Tab entry, including when on another workspace.
        if (this._window.get_title() === 'Deskspace')
            this._window.show_in_window_list();
        else
            this._window.hide_from_window_list();
        this._desktopConfigured = true;
        this._signalIDs.push(
            this._window.connect('workspace-changed', () => this.syncWorkspace()),
            this._window.connect('notify::on-all-workspaces', () => this.syncWorkspace()),
            this._window.connect('position-changed', () => this._moveIntoPlace()),
            this._window.connect('raised', () => this._window.lower()),
            this._window.connect('notify::above', () => {
                if (this._window.is_above())
                    this._window.unmake_above();
            }),
            this._window.connect('notify::minimized', () => {
                if (this._window.minimized)
                    this._window.unminimize();
            }),
            this._window.connect('notify::fullscreen', () => {
                if (this._window.is_fullscreen())
                    this._window.unmake_fullscreen();
            }),
            this._window.connect('notify::maximized-horizontally', () => this._unmaximizeDesktop()),
            this._window.connect('notify::maximized-vertically', () => this._unmaximizeDesktop())
        );
        this.syncWorkspace();
        this._window.lower();
    }

    _unmaximizeDesktop() {
        if (this._window.get_maximize_flags())
            this._window.unmaximize();
    }

    destroy() {
        for (const signalID of this._signalIDs)
            this._window.disconnect(signalID);

        if (this._moveIntoPlaceID) {
            GLib.source_remove(this._moveIntoPlaceID);
            this._moveIntoPlaceID = 0;
        }
        if (this._keepAtTop && !this.windowUnmanaged)
            this._window.unmake_above();

        if (!this.windowUnmanaged) {
            if (this._mappingInhibited)
                this._window.uninhibit_mapped();
            if (this._desktopConfigured)
                this._window.show_in_window_list();
        }

        this._window = null;
        this._waylandClient = null;
    }

    setWaylandClient(client) {
        this._waylandClient = client;
    }

    _parseTitle() {
        this._x = null;
        this._y = null;
        const keepAtTop = this._keepAtTop;
        this._keepAtTop = false;
        const showInAllDesktops = this._showInAllDesktops;
        this._showInAllDesktops = false;
        this._fixed = false;
        let title = this._window.get_title();
        if (title !== null) {
            if ((title.length > 0) && (title[title.length - 1] === ' ')) {
                if ((title.length > 1) && (title[title.length - 2] === ' '))
                    title = '@!HTD';
                else
                    title = '@!H';
            }
            const pos = title.search('@!');
            if (pos !== -1) {
                const extraChars = title.substring(pos + 2).trim().toUpperCase();
                for (const char of extraChars) {
                    switch (char) {
                    case 'T':
                        this._keepAtTop = true;
                        break;
                    case 'D':
                        this._showInAllDesktops = true;
                        break;
                    }
                }
            }
            // This string must match the one at desktopManager.js
            if (title === 'Deskspace' || title.startsWith('Deskspace Monitor ')) {
                this._keepAtTop = false;
                this._showInAllDesktops = false;
                this._fixed = true;
                try {
                    const desktopIndex = title === 'Deskspace'
                        ? Main.layoutManager.primaryIndex : parseInt(title.substring('Deskspace Monitor '.length).trim()) - 1;
                    const desktopData = this._X11Emulator.getMonitorData(desktopIndex);
                    this._x = desktopData.x + desktopData.windowMarginLeft;
                    this._y = desktopData.y + desktopData.windowMarginTop;
                } catch (e) {
                    console.log(`Exception ${e.message}.\n${e.stack}`);
                }
                this._configureDesktop();
            }
            if (this._keepAtTop !== keepAtTop) {
                if (this._keepAtTop)
                    this._window.make_above();
                else
                    this._window.unmake_above();
            }
            if (this._showInAllDesktops !== showInAllDesktops) {
                if (this._showInAllDesktops)
                    this._window.stick();
                else
                    this._window.unstick();
            }
            this._moveIntoPlace();
        }
    }
}

/**
 * Gives authenticated GTK surfaces native workspace membership. Despite the
 * inherited name, Deskspace uses NORMAL windows so the primary surface can take
 * part in Alt-Tab and Overview. Titles select roles only after ownership is checked.
 * This controller owns the per-window handlers and releases them in disable().
 */
export class EmulateX11WindowType {
    constructor() {
        this._windowList = [];
        this._waylandClient = null;
        this._monitorData = [];
        this._desktopWorkspace = null;
        this._closeFocusId = 0;
    }

    setMonitorData(data) {
        this._monitorData = data;
    }

    getMonitorData(idx) {
        if (idx >= this._monitorData.length)
            return null;

        return this._monitorData[idx];
    }

    setWaylandClient(client) {
        this._waylandClient = client;
        for (const window of this._windowList) {
            if (window.customJS_ding)
                window.customJS_ding.setWaylandClient(this._waylandClient);
        }
    }

    enable() {
        this.holdDesktopWorkspace();
        global.window_manager.connectObject('destroy', (_manager, actor) => {
            const window = actor.meta_window;
            if (window.customJS_ding?._desktopConfigured || window.skip_taskbar ||
                window.get_window_type() !== Meta.WindowType.NORMAL ||
                window.get_gtk_application_id?.() === 'org.gnome.Nautilus' ||
                window.get_wm_class?.() === 'org.gnome.Nautilus' ||
                window.get_workspace() !== global.workspace_manager.get_active_workspace())
                return;
            if (this._closeFocusId)
                GLib.source_remove(this._closeFocusId);
            // Let Mutter finish removing the closing window before reading its
            // MRU list. Deskspace is a normal window for Alt-Tab, but should be
            // the close-window fallback only after other workspaces are empty.
            this._closeFocusId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this._closeFocusId = 0;
                const focused = global.display.focus_window;
                if (focused && focused !== window && !focused.customJS_ding?._desktopConfigured)
                    return GLib.SOURCE_REMOVE;
                const remaining = global.display.get_tab_list(Meta.TabList.NORMAL_ALL, null)
                    .filter(candidate => candidate !== window && !candidate.customJS_ding?._desktopConfigured &&
                        !candidate.skip_taskbar);
                const target = remaining.find(candidate => candidate.get_workspace() !== this._desktopWorkspace) ??
                    remaining[0] ?? this._windowList.find(candidate => candidate.get_title() === 'Deskspace');
                if (target) {
                    Main.overview.hide();
                    Main.activateWindow(target);
                }
                return GLib.SOURCE_REMOVE;
            });
        }, this);
        console.log('Deskspace: desktop assigned to workspace 1');
        global.workspace_manager.connectObject(
            'active-workspace-changed', () => {
                const onDesktop = global.workspace_manager.get_active_workspace() === this._desktopWorkspace;
                if (onDesktop !== this._onDesktop) {
                    console.debug(`Deskspace: ${onDesktop ? 'entering' : 'leaving'} desktop workspace`);
                    this._onDesktop = onDesktop;
                }
                this._syncWorkspaces();
            },
            'workspaces-reordered', () => this._syncWorkspaces(),
            'notify::n-workspaces', () => this._syncWorkspaces(), this);
        global.display.connectObject('restacked', () => {
            // Only lower our own surfaces, and only if an ordinary window is
            // below them. This avoids restack loops between desktop monitors.
            const windows = global.get_window_actors().map(actor => actor.get_meta_window());
            let applicationBelow = false;
            for (const window of windows) {
                if (window.customJS_ding?._desktopConfigured) {
                    if (applicationBelow)
                        window.lower();
                } else if (window.get_window_type() !== Meta.WindowType.DESKTOP) {
                    applicationBelow = true;
                }
            }
        }, this);
        global.display.connectObject('window-created', (_, window) => {
            if (this._waylandClient && this._waylandClient.query_window_belongs_to(window))
                this.addWindow(window);
        }, this);
    }

    disable() {
        global.window_manager.disconnectObject(this);
        if (this._closeFocusId) {
            GLib.source_remove(this._closeFocusId);
            this._closeFocusId = 0;
        }
        global.workspace_manager.disconnectObject(this);
        for (const window of this._windowList)
            this._clearWindow(window);

        this._windowList = [];

        // disconnect signals
        global.display.disconnectObject(this);
        this._desktopWorkspace = null;
    }

    /**
     * Adopt a window only after the current Wayland client has authenticated it.
     * The attached ManageWindow owns its title, placement, and visibility handlers.
     */
    addWindow(window) {
        window.customJS_ding = new ManageWindow(window, this._waylandClient, this);
        this._windowList.push(window);
        window.customJS_ding.unmanagedID = window.connect('unmanaged', iWindow => {
            // Keep the workspace during GTK monitor recreation or app restart.
            this.holdDesktopWorkspace();
            iWindow.customJS_ding.windowUnmanaged = true;
            this._clearWindow(iWindow);
            this._windowList = this._windowList.filter(item => item !== iWindow);
        });
        this.refreshWindowsPosition();
    }

    refreshWindowsPosition() {
        this._windowList.forEach(window => {
            window.customJS_ding.refreshWindowPosition();
        });
    }

    get desktopWorkspace() {
        return this._desktopWorkspace;
    }

    /**
     * Keep workspace index 0 available across startup and GTK surface recreation.
     * The desktop belongs to the first position, even if workspace objects reorder.
     */
    holdDesktopWorkspace() {
        this._desktopWorkspace = global.workspace_manager.get_workspace_by_index(0);
        // The primary desktop surface keeps this workspace occupied normally.
        // Shell's public grace API bridges startup and subprocess restart gaps.
        Main.wm.keepWorkspaceAlive(this._desktopWorkspace, 10000);
    }

    _syncWorkspaces() {
        const workspace = global.workspace_manager.get_workspace_by_index(0);
        if (workspace !== this._desktopWorkspace) {
            this.holdDesktopWorkspace();
            console.debug('Deskspace: desktop reassigned to workspace 1');
        }
        for (const window of this._windowList)
            window.customJS_ding.syncWorkspace();
    }

    _clearWindow(window) {
        window.disconnect(window.customJS_ding.unmanagedID);
        window.customJS_ding.destroy();
        window.customJS_ding = null;
    }
};
