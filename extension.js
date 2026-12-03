/* DING: Desktop Icons New Generation for GNOME Shell
 *
 * Copyright (C) 2019 Sergio Costas (rastersoft@gmail.com)
 * Based on code original (C) Carlos Soriano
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
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import * as EmulateX11 from './emulateX11WindowType.js';
import * as VisibleArea from './visibleArea.js';
import {WorkspaceBehaviors} from './workspaceBehaviors.js';
import {OverviewStyle} from './overviewStyle.js';
import {FilesMetadataWindow} from './filesMetadataWindow.js';
import {FilesDockActivation} from './desktopDock.js';
import {findDesktopApplication, registerDesktopApplication} from './desktopApplication.js';
import {BACKEND_APPLICATION_ID, BACKEND_INCOMPATIBLE_EXIT_STATUS} from './backendProtocol.js';

/**
 * Copying the descriptor finishes before Shell's app cache notices it. Wait for
 * that cache so GTK's first windows get their real identity, rather than window:1.
 * The enable-cycle token also removes these temporary handlers on disable.
 */
function waitForDesktopIdentity(appSystem, cancellable) {
    return new Promise((resolve, reject) => {
        if (cancellable.is_cancelled()) {
            reject(new Error('Deskspace application registration was cancelled.'));
            return;
        }
        const desktopId = `${BACKEND_APPLICATION_ID}.desktop`;
        if (appSystem.lookup_app(desktopId)) {
            resolve();
            return;
        }
        let installedId = 0;
        let cancelledId = 0;
        let timeoutId = 0;
        const finish = error => {
            appSystem.disconnect(installedId);
            GObject.signal_handler_disconnect(cancellable, cancelledId);
            if (timeoutId)
                GLib.source_remove(timeoutId);
            if (error)
                reject(error);
            else
                resolve();
        };
        installedId = appSystem.connect('installed-changed', () => {
            if (appSystem.lookup_app(desktopId))
                finish();
        });
        // Use the GObject signal API: Gio.Cancellable.disconnect() can block
        // when called from inside its own cancellation callback.
        cancelledId = GObject.Object.prototype.connect.call(cancellable, 'cancelled', () => {
            finish(new Error('Deskspace application registration was cancelled.'));
        });
        timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 10000, () => {
            timeoutId = 0;
            finish(new Error('Shell could not register Deskspace’s application identity. Turn Deskspace off and on to retry.'));
            return GLib.SOURCE_REMOVE;
        });
    });
}

/**
 * Owns the Shell controllers and desktop subprocess for each enable cycle.
 * GTK and file operations stay in their own process; Shell handles workspace
 * policy and authenticates that process's windows. disable() tears down both.
 */
export default class Deskspace extends Extension {
    constructor(metadata) {
        super(metadata);
        this.DesktopIconsUsableArea = null;
        this.data = {};
        this.data.launchDesktopId = 0;
        this.data.currentProcess = null;
        this.data.launchCancellable = null;

        // Create the window controller in enable(), when Shell integration begins.
        this.data.x11Manager = null;
        this.data.visibleArea = null;
    }

    enable() {
        this.data.launchCancellable = new Gio.Cancellable();
        if (!this.data.x11Manager)
            this.data.x11Manager = new EmulateX11.EmulateX11WindowType();

        if (!this.DesktopIconsUsableArea) {
            this.DesktopIconsUsableArea = new VisibleArea.VisibleArea();
            this.data.visibleArea = this.DesktopIconsUsableArea;
        }
        this.data.startupPreparedId = null;
        if (Main.layoutManager._startingUp) {
            this.data.startupPreparedId = Main.layoutManager.connect('startup-complete', () => {
                Main.layoutManager.disconnect(this.data.startupPreparedId);
                this.data.startupPreparedId = null;
                this.updateDesktopGeometry();
                const actor = global.get_window_actors().find(candidate =>
                    candidate.meta_window?.customJS_ding?._desktopConfigured &&
                    candidate.meta_window.get_title() === 'Deskspace');
                this._applyStartupView(actor?.meta_window);
            });
        }
        // Start GTK while Shell animates startup; choose the user's view afterward.
        this.innerEnable();
    }

    disable() {
        this.data.filesDockActivation?.disable();
        this.data.filesDockActivation = null;
        this.data.filesMetadataWindow?.disable();
        this.data.filesMetadataWindow = null;
        if (this.data.overviewStyle) {
            this.data.overviewStyle.disable();
            this.data.overviewStyle = null;
        }
        this.data.startupViewPending = false;
        if (this.data.workspaceBehaviors) {
            this.data.workspaceBehaviors.disable();
            this.data.workspaceBehaviors = null;
        }
        this.DesktopIconsUsableArea = null;
        this.data.launchCancellable.cancel();
        this.data.launchCancellable = null;
        this.killCurrentProcess();
        this.data.x11Manager.disable();
        this.data.visibleArea.disable();

        if (this.data.disableTimerId) {
            this.data.disableTimer.disconnect(this.data.disableTimerId);
            this.data.disableTimerId = 0;
            this.data.disableTimer = undefined;
        }

        this.data.desktopGeometry = undefined;

        // disconnect signals only if connected
        if (this.data.dbusConnectionGroupId) {
            this.data.dbusConnection.unexport_action_group(this.data.dbusConnectionGroupId);
            this.data.dbusConnectionGroupId = 0;
            this.data.dbusConnection = undefined;
        }

        if (this.data.dbusConnectionId) {
            Gio.bus_unown_name(this.data.dbusConnectionId);
            this.data.dbusConnectionId = 0;
        }
        this.data.actionGroup = undefined;

        if (this.data.scaleFactorId) {
            St.ThemeContext.get_for_stage(global.stage).disconnect(this.data.scaleFactorId);
            this.data.scaleFactorId = 0;
        }
        if (this.data.visibleAreaId) {
            this.data.visibleArea.disconnect(this.data.visibleAreaId);
            this.data.visibleAreaId = 0;
        }
        if (this.data.startupPreparedId) {
            Main.layoutManager.disconnect(this.data.startupPreparedId);
            this.data.startupPreparedId = 0;
        }
        if (this.data.monitorsChangedId) {
            Main.layoutManager.disconnect(this.data.monitorsChangedId);
            this.data.monitorsChangedId = 0;
        }
        if (this.data.workareasChangedId) {
            global.display.disconnect(this.data.workareasChangedId);
            this.data.workareasChangedId = 0;
        }
        if (this.data.sizeChangedId) {
            global.window_manager.disconnect(this.data.sizeChangedId);
            this.data.sizeChangedId = 0;
        }
        global.workspace_manager.disconnectObject(this);
        global.window_manager.disconnectObject(this);
        this.data.x11Manager = null;
        this.data.visibleArea = null;
    }

    /**
     * Export control actions before launching GTK so it can discover geometry
     * and workspace state while Shell is still starting up.
     */
    innerEnable() {
        this.data.x11Manager.enable();
        this.data.settings = this.getSettings();
        const previousFade = this.data.settings.get_user_value('desktop-fade-duration');
        if (this.data.settings.get_user_value('desktop-fade-in') === null && previousFade !== null)
            this.data.settings.set_boolean('desktop-fade-in', previousFade.get_double() > 0);
        this.data.startupViewPending = true;
        this.data.overviewStyle = new OverviewStyle(active => {
            if (this.data.actionGroup)
                this.data.actionGroup.change_action_state('desktopOverviewActive', new GLib.Variant('b', active));
        }, () => this.data.startupViewPending &&
            this.data.settings?.get_boolean('start-on-desktop') &&
            this.data.settings?.get_boolean('desktop-fade-in'));
        this.data.overviewStyle.enable();
        this.data.workspaceBehaviors = new WorkspaceBehaviors(this.data.settings, () => this.data.startupViewPending);
        this.data.filesDockActivation = new FilesDockActivation();
        this.data.filesDockActivation.enable();
        this.data.workspaceBehaviors.enable();
        global.window_manager.connectObject('map', (_manager, actor) => this._applyStartupView(actor.meta_window), this);
        global.workspace_manager.connectObject(
            'active-workspace-changed', () => this.updateDesktopWorkspaceState(),
            'workspaces-reordered', () => {
                this.updateDesktopGeometry();
                this.updateDesktopWorkspaceState();
            },
            'notify::n-workspaces', () => this.updateDesktopWorkspaceState(), this);

        // Send monitor changes over D-Bus; GTK rebuilds its grids without a process restart.
        this.data.monitorsChangedId = Main.layoutManager.connect('monitors-changed', () => this.updateDesktopGeometry());
        /*
        * Any change in the workareas must be detected too, for example if the used size
        * changes.
        */
        this.data.workareasChangedId = global.display.connect('workareas-changed', () => this.updateDesktopGeometry());

        /*
        * This callback allows to detect a change in the working area (like when changing the Scale value)
        */
        this.data.visibleAreaId = this.data.visibleArea.connect('updated-usable-area', () => this.updateDesktopGeometry());

        /*
         * This callback allows to detect a change in the scale factor, to adapt the desktop geometry to it.
         */
        this.data.scaleFactorId = St.ThemeContext.get_for_stage(global.stage).connect('notify::scale-factor',
            () => this.updateDesktopGeometry());

        if (this.data.launchDesktopId) {
            GLib.source_remove(this.data.launchDesktopId);
            this.data.launchDesktopId = 0;
        }

        this.data.dbusConnectionId = Gio.bus_own_name(Gio.BusType.SESSION, 'com.stevenjaycohen.deskspace.extension', Gio.BusNameOwnerFlags.NONE, null, connection => {
            this.data.dbusConnection = connection;

            this.data.disableTimer = new Gio.SimpleAction({
                name: 'disableTimer',
            });
            this.data.desktopGeometry = Gio.SimpleAction.new_stateful('desktopGeometry', new GLib.VariantType('av'), this.getDesktopGeometry());
            this.data.desktopGeometry.set_enabled(true);
            this.data.disableTimerId = this.data.disableTimer.connect('activate', () => {
                if (this.data.currentProcess && this.data.currentProcess.subprocess)
                    this.data.currentProcess.cancel_timer();
            });
            this.data.actionGroup = new Gio.SimpleActionGroup();
            this.data.actionGroup.add_action(this.data.disableTimer);
            this.data.actionGroup.add_action(this.data.desktopGeometry);
            this.data.actionGroup.add_action(Gio.SimpleAction.new_stateful(
                'desktopWorkspaceActive', null, this.getDesktopWorkspaceActive()));
            this.data.actionGroup.add_action(Gio.SimpleAction.new_stateful(
                'desktopOverviewActive', null, new GLib.Variant('b', this.data.overviewStyle.active)));

            this.data.dbusConnectionGroupId = this.data.dbusConnection.export_action_group(
                '/com/stevenjaycohen/deskspace/extension/control',
                this.data.actionGroup
            );
            this.launchDesktop();
        }, null);
    }

    /**
     * Kills the current desktop program
     */
    killCurrentProcess() {
        if (this.data.launchDesktopId) {
            GLib.source_remove(this.data.launchDesktopId);
            this.data.launchDesktopId = 0;
        }

        // destroy() cancels the exit callback, so an intentional stop cannot relaunch GTK.
        if (this.data.currentProcess)
            this.data.currentProcess.destroy();
        this.data.currentProcess = null;
        this.data.x11Manager.setWaylandClient(null);
    }

    /**
     *
     */
    getDesktopWorkspaceActive() {
        return new GLib.Variant('b', global.workspace_manager.get_active_workspace_index() === 0);
    }

    updateDesktopWorkspaceState() {
        if (this.data.actionGroup)
            this.data.actionGroup.change_action_state('desktopWorkspaceActive', this.getDesktopWorkspaceActive());
    }

    _applyStartupView(window) {
        if (Main.layoutManager._startingUp || !this.data.startupViewPending || !window?.customJS_ding?._desktopConfigured ||
            window.get_title() !== 'Deskspace')
            return;
        this.data.startupViewPending = false;
        if (this.data.settings.get_boolean('start-on-desktop')) {
            // Choosing the workspace alone can leave keyboard focus with an
            // autostart window or Shell, so desktop shortcuts never receive it.
            Main.activateWindow(window, undefined, 0);
        } else {
            Main.overview.show();
        }
    }

    updateDesktopGeometry() {
        if (this.data.actionGroup && (Main.layoutManager.monitors.length !== 0)) {
            this.data.actionGroup.change_action_state('desktopGeometry', this.getDesktopGeometry());
            this.data.x11Manager.refreshWindowsPosition();
        }
    }

    /**
     *
     */
    getDesktopGeometry() {
        const desktopVariantList = [];
        const desktopList = [];
        const ws = global.workspace_manager.get_workspace_by_index(0);
        const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
        for (let monitorIndex = 0; monitorIndex < Main.layoutManager.monitors.length; monitorIndex++) {
            const area = this.data.visibleArea.getMonitorGeometry(ws, monitorIndex);
            const monitorData = {
                'x': area.x,
                'y': area.y,
                'width': area.width,
                'height': area.height,
                scaleFactor,
                'marginTop': area.marginTop,
                'marginBottom': area.marginBottom,
                'marginLeft': area.marginLeft,
                'marginRight': area.marginRight,
                monitorIndex,
                'primaryMonitor': Main.layoutManager.primaryIndex,
                'windowMarginTop': area.windowMarginTop,
                'windowMarginBottom': area.windowMarginBottom,
                'windowMarginLeft': area.windowMarginLeft,
                'windowMarginRight': area.windowMarginRight,
            };
            /* console.log(`Monitor ${monitorIndex}`);
            for (let a in monitorData) {
                console.log(`    ${a}: ${monitorData[a]}`);
            }*/
            const desktopListElement = new GLib.Variant('a{sd}', monitorData);
            desktopVariantList.push(desktopListElement);
            desktopList.push(monitorData);
        }
        this.data.x11Manager.setMonitorData(desktopList);
        return new GLib.Variant('av', desktopVariantList);
    }

    /**
     * Schedule a restart after releasing the previous process and Wayland client.
     * disable() removes this source before it can launch another process.
     *
     * @param {number} reloadTime - Delay in milliseconds; short-lived runs are throttled.
     */
    doRelaunch(reloadTime) {
        if (this.data.currentProcess)
            this.data.currentProcess.destroy();
        this.data.currentProcess = null;
        this.data.x11Manager.setWaylandClient(null);
        if (this.data.launchDesktopId) {
            GLib.source_remove(this.data.launchDesktopId);
            this.data.launchDesktopId = 0;
        }
        this.data.launchDesktopId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, reloadTime, () => {
            this.data.launchDesktopId = 0;
            this.launchDesktop();
            return false;
        });
    }

    /**
     * Capture this enable cycle's cancellable before discovery starts. A later
     * enable gets a new token, so finishing an old request cannot revive a launch.
     * Geometry travels through the control actions, rather than launch arguments.
     */
    launchDesktop() {
        const cancellable = this.data.launchCancellable;
        findDesktopApplication(this.path, cancellable).then(async application => {
            if (cancellable.is_cancelled())
                return;
            await registerDesktopApplication(this.path, cancellable);
            await waitForDesktopIdentity(Shell.AppSystem.get_default(), cancellable);
            if (cancellable.is_cancelled())
                return;
            this.data.filesMetadataWindow ??= new FilesMetadataWindow();
            await this.data.filesMetadataWindow.enable();
            if (!cancellable.is_cancelled())
                this._launchDesktopProcess(application);
        }).catch(error => {
            if (!cancellable.is_cancelled())
                Main.notifyError('Deskspace desktop application unavailable', error.message);
        });
    }

    _launchDesktopProcess(application) {
        console.log('Deskspace: launching desktop process');
        this.data.x11Manager.holdDesktopWorkspace();
        const {argv} = application;

        const launchTime = GLib.get_monotonic_time();
        const process = new LaunchSubprocess(0, 'Deskspace', (status, ready, signal) => {
            if (this.data.currentProcess !== process)
                return;
            this.data.currentProcess = null;
            const delta = GLib.get_monotonic_time() - launchTime;
            const reloadTime = delta < 1000000 ? 1000 : 1;
            const stopRelaunch = [BACKEND_INCOMPATIBLE_EXIT_STATUS, 126, 127].includes(status) || !ready;
            const reason = status !== null ? `exit status ${status}` : `signal ${signal}`;
            if (this.data.settings?.get_boolean('debug-logging')) {
                console.warn(`Deskspace: desktop process exited: ${reason}; uptime=${(delta / 1000000).toFixed(3)}s; startupReady=${ready}; ` +
                    (stopRelaunch ? 'automatic restart stopped.' : `restarting in ${reloadTime}ms.`));
            }
            if (stopRelaunch) {
                this.data.x11Manager.setWaylandClient(null);
                Main.notifyError('Deskspace desktop application needs attention',
                    (!ready ? 'The Deskspace desktop process stopped before completing startup. ' : '') +
                    'Reinstall the Deskspace extension and check its runtime dependencies, then turn Deskspace off and on.');
                return;
            }
            this.doRelaunch(reloadTime);
        }, this.data.settings);
        this.data.currentProcess = process;
        this.data.currentProcess.set_cwd(GLib.get_home_dir());
        if (this.data.currentProcess.spawnv(argv) === null) {
            process.destroy();
            this.data.currentProcess = null;
            this.data.x11Manager.setWaylandClient(null);
            Main.notifyError('Deskspace desktop application could not start',
                'Check the Deskspace extension installation and runtime dependencies, then turn Deskspace off and on.');
            return;
        }
        this.data.x11Manager.setWaylandClient(this.data.currentProcess);
        // A desktop on an inactive workspace may not receive a map event.
        // Select its workspace after a successful launch so startup can finish.
        if (!Main.layoutManager._startingUp && this.data.startupViewPending && this.data.settings.get_boolean('start-on-desktop'))
            global.workspace_manager.get_workspace_by_index(0).activate(global.get_current_time());
    }
}

/**
 * Owns one GTK subprocess, its authenticated Wayland client, output stream,
 * startup watchdog, and wait callback. destroy() cancels I/O and waiting before
 * signalling the process; an intentional stop must not call the restart handler.
 */
class LaunchSubprocess {
    constructor(flags, processId, onExit, settings = null) {
        this._process_id = processId;
        this._onExit = onExit;
        this._settings = settings;
        this.cancellable = new Gio.Cancellable();
        this._launcher = new Gio.SubprocessLauncher({flags: flags | Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_MERGE});
        this.subprocess = null;
        this._launch_timer = 0;
        this._waiting_for_windows = 0;
    }

    spawnv(argv) {
        try {
            // New API introduced in https://gitlab.gnome.org/GNOME/mutter/-/merge_requests/4491
            this._waylandClient = Meta.WaylandClient.new_subprocess(global.context, this._launcher, argv);
            this.subprocess = this._waylandClient.get_subprocess();
        } catch (e) {
            this.subprocess = null;
            console.log(`Error while trying to launch Deskspace process: ${e.message}\n${e.stack}`);
        }
        this._launcher.close();
        this._launcher = null;
        if (this.subprocess) {
            /*
                 * It reads STDOUT and STDERR and sends it to the journal using console.log(). This allows to
                 * have any error from the desktop app in the same journal than other extensions. Every line from
                 * the desktop program is prepended with the "process_id" parameter sent in the constructor.
                 */
            this._dataInputStream = Gio.DataInputStream.new(this.subprocess.get_stdout_pipe());
            this.read_output();
            const cancellable = this.cancellable;
            this.subprocess.wait_async(cancellable, (process, result) => {
                try {
                    process.wait_finish(result);
                } catch (error) {
                    if (!error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        console.error(error, 'Deskspace: waiting for desktop process');
                    return;
                }
                if (cancellable.is_cancelled())
                    return;
                const onExit = this._onExit;
                const status = process.get_if_exited() ? process.get_exit_status() : null;
                const signal = status === null ? process.get_term_sig() : null;
                const ready = this._waiting_for_windows === 0;
                this.subprocess = null;
                this.destroy();
                onExit(status, ready, signal);
            });
            if (Main.layoutManager.monitors.length !== 0) {
                // Give GTK six seconds to acknowledge startup or expose an owned window;
                // otherwise force an exit so the owner can report the failed startup.
                // Secondary GTK surfaces can stay unmapped away from workspace 1;
                // don't wait for a mapped surface on every monitor.
                this._waiting_for_windows = 1;
                this._launch_timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 6000, () => {
                    this._launch_timer = 0;
                    if (this._settings?.get_boolean('debug-logging'))
                        console.warn(`${this._process_id}: startup watchdog timed out after 6 seconds; terminating the desktop process because startup was not acknowledged.`);
                    this.subprocess.force_exit();
                    return false;
                });
            }
        }
        return this.subprocess;
    }

    cancel_timer() {
        if (this._launch_timer !== 0) {
            GLib.source_remove(this._launch_timer);
            this._launch_timer = 0;
            this._waiting_for_windows = 0;
        }
    }

    set_cwd(cwd) {
        this._launcher.set_cwd(cwd);
    }

    destroy() {
        this.cancel_timer();
        this._onExit = null;
        this._settings = null;
        if (this.cancellable) {
            this.cancellable.cancel();
            this.cancellable = null;
        }
        if (this._launcher) {
            this._launcher.close();
            this._launcher = null;
        }
        if (this.subprocess) {
            this.subprocess.send_signal(15);
            this.subprocess = null;
        }
        this._waylandClient = null;
        // The cancelled read finishes and closes its own captured stream.
        this._dataInputStream = null;
    }

    read_output() {
        if (!this._dataInputStream)
            return;

        const stream = this._dataInputStream;
        const cancellable = this.cancellable;
        stream.read_line_async(GLib.PRIORITY_DEFAULT, cancellable, (object, res) => {
            try {
                const [output] = object.read_line_finish_utf8(res);
                if (cancellable.is_cancelled()) {
                    stream.close(null);
                    return;
                }
                if (output === null) {
                    stream.close(null);
                    if (this._dataInputStream === stream)
                        this._dataInputStream = null;
                    return;
                }
                if (output.length)
                    print(`${this._process_id}: ${output}`);
            } catch (e) {
                stream.close(null);
                if (cancellable.is_cancelled())
                    return;
                if (this._dataInputStream === stream)
                    this._dataInputStream = null;
                if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    console.error(e, `${this._process_id}_Error`);
                return;
            }

            this.read_output();
        });
    }

    /**
     * Ask Mutter about ownership of the inherited Wayland connection. A title
     * or application ID can be copied by another client and is not authentication.
     * A successful ownership check also satisfies the startup watchdog.
     *
     * @param {Meta.Window} window - Candidate from Shell's window-created signal.
     * @returns {boolean} Whether this live subprocess owns the window.
     */
    query_window_belongs_to(window) {
        if (!this.subprocess)
            return false;

        try {
            const ownsWindow = this._waylandClient.owns_window(window);
            if (ownsWindow && (this._launch_timer !== 0) && (this._waiting_for_windows !== 0)) {
                console.log(`Received notification for window. ${this._waiting_for_windows - 1} notifications remaining.`);
                this._waiting_for_windows--;
                if (this._waiting_for_windows === 0)
                    this.cancel_timer();
            }
            return ownsWindow;
        } catch (error) {
            console.log(`Exception error: ${error.message}\n${error.stack}`);
            return false;
        }
    }
};
