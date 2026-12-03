// SPDX-License-Identifier: GPL-3.0-only
// Test-only probe loaded into an isolated Shell; never installed in the release ZIP.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const checks = [];
const events = [];
const connections = [];
const started = GLib.get_monotonic_time();
const delay = milliseconds => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, milliseconds, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));
const windows = () => global.get_window_actors().map(actor => actor.meta_window);
const desktop = () => windows().find(window => window.customJS_ding?._desktopConfigured &&
    window.get_title() === 'Deskspace');
const surfaces = () => windows().filter(window => window.customJS_ding?._desktopConfigured &&
    (window.get_title() === 'Deskspace' || window.get_title()?.startsWith('Deskspace Monitor ')));

async function command(argv) {
    const process = Gio.Subprocess.new(argv, Gio.SubprocessFlags.NONE);
    await new Promise((resolve, reject) => process.wait_check_async(null, (_process, result) => {
        try {
            process.wait_check_finish(result);
            resolve();
        } catch (error) {
            reject(error);
        }
    }));
}

async function waitForExit(process) {
    await new Promise((resolve, reject) => process.wait_async(null, (source, result) => {
        try {
            source.wait_finish(result);
            resolve();
        } catch (error) {
            reject(error);
        }
    }));
}

function state(event) {
    return {event, milliseconds: (GLib.get_monotonic_time() - started) / 1000,
        active: global.workspace_manager.get_active_workspace_index(), overview: Main.overview.visible,
        grabbed: global.stage.is_grabbed,
        desktopSurfaces: surfaces().map(window => ({title: window.get_title(),
            workspace: window.get_workspace()?.index(), monitor: window.get_monitor(),
            visible: window.get_compositor_private()?.visible})),
        // Diagnostic observation only; production code must not depend on this private adjustment.
        overviewWorkspace: Main.overview._overview.controls._workspacesDisplay._scrollAdjustment.value};
}

function check(name, passed) {
    checks.push({name, passed: Boolean(passed), state: state(name)});
}

async function waitFor(predicate, timeout = 10000) {
    const deadline = GLib.get_monotonic_time() + timeout * 1000;
    while (GLib.get_monotonic_time() < deadline) {
        const value = predicate();
        if (value)
            return value;
        await delay(100);
    }
    throw new Error('Timed out waiting for integration condition');
}

// Installed only into the disposable copy, before Shell enables the extension.
// Record actual cold-start ordering without adding production timers or logs.
export function watchStartup(ExtensionClass) {
    const record = event => events.push({event, microseconds: GLib.get_monotonic_time(),
        startingUp: Main.layoutManager._startingUp, overview: Main.overview.visible});
    connections.push([Main.layoutManager, Main.layoutManager.connect('startup-complete', () => record('startup-complete'))]);
    if (GLib.getenv('DESKSPACE_TEST_CASE') === 'startup-focus') {
        const applyView = ExtensionClass.prototype._applyStartupView;
        ExtensionClass.prototype._applyStartupView = function (window) {
            if (!Main.layoutManager._startingUp && this.data.startupViewPending &&
                window?.customJS_ding?._desktopConfigured && window.get_title() === 'Deskspace') {
                const other = windows().find(candidate => candidate.get_title() === 'Deskspace integration window');
                check('autostart test window is ready before the startup view is chosen', Boolean(other));
                other?.activate(global.get_current_time());
            }
            return applyView.call(this, window);
        };
    }
    const launch = ExtensionClass.prototype._launchDesktopProcess;
    ExtensionClass.prototype._launchDesktopProcess = function (application) {
        record('GTK launch');
        return launch.call(this, application);
    };
    const enable = ExtensionClass.prototype.innerEnable;
    ExtensionClass.prototype.innerEnable = function () {
        record('extension setup');
        enable.call(this);
        const fade = this.data.workspaceBehaviors._components.find(component => component.key === 'desktop-fade-in').behavior;
        const startFade = fade._fade;
        fade._fade = function (actor) {
            record('fade');
            return startFade.call(this, actor);
        };
    };
}

export async function run() {
    try {
        if (GLib.getenv('DESKSPACE_TEST_CASE').startsWith('startup')) {
            const startupKeyboard = global.stage.get_context().get_backend().get_default_seat()
                .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
            if (GLib.getenv('DESKSPACE_TEST_CASE') === 'startup-focus')
                Gio.Subprocess.new(['gjs', '-m', GLib.getenv('DESKSPACE_TEST_WINDOW_SCRIPT')], Gio.SubprocessFlags.NONE);
            await waitFor(() => desktop() && surfaces().length === Number(GLib.getenv('DESKSPACE_TEST_MONITORS')) &&
                !Main.layoutManager._startingUp && events.some(event => event.event === 'fade'));
            await waitFor(() => surfaces().every(window => window.get_compositor_private()?.opacity === 255));
            const launch = events.find(event => event.event === 'GTK launch');
            const complete = events.find(event => event.event === 'startup-complete');
            const fade = events.find(event => event.event === 'fade');
            const onDesktop = GLib.getenv('DESKSPACE_TEST_CASE') !== 'startup-overview';
            check('GTK launch overlaps Shell startup', launch.startingUp && launch.microseconds < complete.microseconds);
            check('fade waits until Shell startup is complete', !fade.startingUp && fade.microseconds >= complete.microseconds);
            check('startup view matches the preference', onDesktop
                ? !Main.overview.visible && global.workspace_manager.get_active_workspace_index() === 0
                : Main.overview.visible);
            check('Desktop fade is visible in the requested view', onDesktop ? !fade.overview : fade.overview);
            check('cold startup leaves desktop surfaces fully visible', surfaces().every(window => window.get_compositor_private()?.opacity === 255));
            check('cold startup keeps every monitor surface on workspace 1', surfaces().every(window => window.get_workspace()?.index() === 0));
            const extension = Main.extensionManager.lookup('deskspace@stevenjaycohen.com').stateObj;
            check('cold startup retains authenticated Files grouping', extension.data.currentProcess.query_window_belongs_to(desktop()) &&
                Shell.WindowTracker.get_default().get_window_app(desktop())?.get_id() === 'org.gnome.Nautilus.desktop');
            check('startup completion listener is released', !extension.data.startupPreparedId);
            if (onDesktop) {
                events.push({event: 'cold startup focus', title: global.display.focus_window?.get_title() ?? null});
                check('cold startup gives Desktop keyboard focus', global.display.focus_window === desktop());
                const keyboard = startupKeyboard;
                keyboard.notify_keyval(GLib.get_monotonic_time(), Clutter.KEY_Control_L, Clutter.KeyState.PRESSED);
                keyboard.notify_keyval(GLib.get_monotonic_time(), Clutter.KEY_n, Clutter.KeyState.PRESSED);
                keyboard.notify_keyval(GLib.get_monotonic_time(), Clutter.KEY_n, Clutter.KeyState.RELEASED);
                keyboard.notify_keyval(GLib.get_monotonic_time(), Clutter.KEY_Control_L, Clutter.KeyState.RELEASED);
                await delay(1500);
                check('Ctrl+N opens Files immediately after login without a focus workaround', windows().some(window =>
                    window.get_gtk_application_id() === 'org.gnome.Nautilus' && !window.skip_taskbar));
            }
            return;
        }
        const startingExtension = await waitFor(() => {
            const extension = Main.extensionManager.lookup('deskspace@stevenjaycohen.com')?.stateObj;
            return extension?.data.dbusConnectionGroupId ? extension : null;
        });
        const registration = startingExtension.data.launchCancellable;
        check('fresh private installation has no standalone backend',
            !Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_data_dir(), 'deskspace'])).query_exists(null));
        check('first registration is pending before a desktop process exists', !startingExtension.data.currentProcess);
        await command(['gnome-extensions', 'disable', 'deskspace@stevenjaycohen.com']);
        await delay(200);
        check('disable during registration cancels the request without a late process or retry',
            registration.is_cancelled() && !startingExtension.data.currentProcess &&
            !startingExtension.data.launchDesktopId && surfaces().length === 0);
        await command(['gnome-extensions', 'enable', 'deskspace@stevenjaycohen.com']);
        await waitFor(desktop);
        if (GLib.getenv('DESKSPACE_TEST_CASE') === 'file-drag') {
            await delay(800);
            const directory = GLib.path_get_dirname(GLib.getenv('DESKSPACE_TEST_DESKTOP'));
            const documents = Gio.File.new_for_path(GLib.build_filenamev([directory, 'Documents']));
            const extension = Main.extensionManager.lookup('deskspace@stevenjaycohen.com').stateObj;
            const helperController = extension.data.filesMetadataWindow;
            const helper = helperController?._window;
            check('bundled extension owns a hidden Files metadata window', helper?.skip_taskbar && !helper.get_compositor_private().visible);
            await command(['nautilus', '--new-window', documents.get_path()]);
            const files = await waitFor(() => windows().find(window => window.get_gtk_application_id() === 'org.gnome.Nautilus' && !window.skip_taskbar && window.get_title() === 'Documents'));
            files.unmaximize();
            files.move_resize_frame(true, 450, 100, 950, 700);
            await delay(800);
            Main.overview.hide();
            Main.activateWindow(desktop());
            await delay(600);
            const control = Gio.DBusActionGroup.get(Gio.DBus.session, desktop().get_gtk_unique_bus_name(), desktop().get_gtk_application_object_path());
            await waitFor(() => control.has_action('integrationDragState'));
            control.activate_action('integrationDragState', null);
            const state = await waitFor(() => {
                const data = JSON.parse(control.get_action_state('integrationDragState').get_string()[0]);
                const items = data.items;
                return items?.length ? items : null;
            });
            const [x1, y1, x2] = state[0].coordinates;
            const pointer = global.stage.get_context().get_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
            const keyboard = global.stage.get_context().get_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
            pointer.notify_absolute_motion(GLib.get_monotonic_time(), 800, 800);
            await delay(200);
            const drag = async (x, y, endX, endY) => {
                pointer.notify_absolute_motion(GLib.get_monotonic_time(), x, y);
                await delay(100);
                events.push({event: 'drag start pointer', expected: [x, y], actual: global.get_pointer().slice(0, 2),
                    actor: String(global.stage.get_actor_at_pos(Clutter.PickMode.ALL, x, y))});
                // Let separate compositor events settle pointer placement.
                pointer.notify_absolute_motion(GLib.get_monotonic_time(), x, y);
                await delay(100);
                pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
                await delay(100);
                for (let step = 1; step <= 15; step++) {
                    pointer.notify_absolute_motion(GLib.get_monotonic_time(), x + (endX - x) * step / 15, y + (endY - y) * step / 15);
                    await delay(40);
                }
                await delay(300);
                pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
                await delay(1500);
            };
            const rect = files.get_frame_rect();
            events.push({event: 'drag geometry', icon: state[0], frame: {x: rect.x, y: rect.y, width: rect.width, height: rect.height}});
            pointer.notify_absolute_motion(GLib.get_monotonic_time(), (x1 + x2) / 2, y1 + 50);
            await delay(100);
            pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
            await delay(100);
            pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
            await delay(600);
            Main.overview.hide();
            await delay(600);
            Main.activateWindow(desktop());
            await drag((x1 + x2) / 2, y1 + 85, rect.x + 500, rect.y + 250);
            control.activate_action('integrationDragState', null);
            await delay(200);
            const sourceState = JSON.parse(control.get_action_state('integrationDragState').get_string()[0]);
            events.push(sourceState);
            check('outgoing drag reaches the GTK drag source', sourceState.events.some(event => event.event === 'begin'));
            const source = Gio.File.new_for_path(GLib.build_filenamev([directory, 'Desktop/test-file.txt']));
            const destination = documents.get_child('test-file.txt');
            events.push({event: 'outgoing drag', sourceExists: source.query_exists(null), destinationExists: destination.query_exists(null)});
            const contents = file => new TextDecoder().decode(file.load_contents(null)[1]);
            check('Desktop to Documents uses a normal same-filesystem move', !source.query_exists(null) && destination.query_exists(null) &&
                contents(destination) === 'Disposable Deskspace integration test.\n');
            if (destination.query_exists(null)) destination.delete(null);
            for (const [label, modifier, copy] of [['Ctrl-copy', Clutter.KEY_Control_L, true], ['Shift-move', Clutter.KEY_Shift_L, false]]) {
                if (!source.query_exists(null))
                    source.replace_contents(new TextEncoder().encode('Disposable Deskspace integration test.\n'), null, false, Gio.FileCreateFlags.NONE, null);
                await delay(800);
                const icon = await waitFor(() => {
                    control.activate_action('integrationDragState', null);
                    return JSON.parse(control.get_action_state('integrationDragState').get_string()[0]).items.find(item => item.uri === source.get_uri());
                });
                const [left, top, right] = icon.coordinates;
                Main.activateWindow(desktop());
                await delay(300);
                keyboard.notify_keyval(GLib.get_monotonic_time(), modifier, Clutter.KeyState.PRESSED);
                await drag((left + right) / 2, top + 50, rect.x + 500, rect.y + 250);
                keyboard.notify_keyval(GLib.get_monotonic_time(), modifier, Clutter.KeyState.RELEASED);
                check(`Desktop to Documents honors ${label}`, source.query_exists(null) === copy && destination.query_exists(null) &&
                    contents(destination) === 'Disposable Deskspace integration test.\n');
                if (destination.query_exists(null)) destination.delete(null);
            }
            const incoming = documents.get_child('drag-in.txt');
            const received = Gio.File.new_for_path(GLib.build_filenamev([directory, 'Desktop/drag-in.txt']));
            for (const [label, modifier, copy] of [['default move', null, false], ['Ctrl-copy', Clutter.KEY_Control_L, true], ['Shift-move', Clutter.KEY_Shift_L, false]]) {
                if (received.query_exists(null)) received.delete(null);
                if (!incoming.query_exists(null))
                    incoming.replace_contents(new TextEncoder().encode('Incoming document drag test.\n'), null, false, Gio.FileCreateFlags.NONE, null);
                Main.activateWindow(files);
                await delay(500);
                if (modifier) keyboard.notify_keyval(GLib.get_monotonic_time(), modifier, Clutter.KeyState.PRESSED);
                await drag(rect.x + 300, rect.y + 140, 300, 700);
                if (modifier) keyboard.notify_keyval(GLib.get_monotonic_time(), modifier, Clutter.KeyState.RELEASED);
                events.push({event: `incoming ${label}`, sourceExists: incoming.query_exists(null), destinationExists: received.query_exists(null)});
                check(`Documents to Desktop honors ${label}`, incoming.query_exists(null) === copy && received.query_exists(null) &&
                    contents(received) === 'Incoming document drag test.\n');
            }
            if (helper) {
                events.push({event: 'helper state', skip: helper.skip_taskbar, visible: helper.get_compositor_private().visible,
                    showing: helper.showing_on_its_workspace(), tabbed: global.display.get_tab_list(Meta.TabList.NORMAL_ALL, null).includes(helper)});
                // Shell 51's switchers and Overview explicitly filter skip_taskbar;
                // Mutter's unfiltered NORMAL_ALL list deliberately includes it.
                check('metadata helper is hidden from normal navigation', helper.skip_taskbar &&
                    !helper.get_compositor_private().visible);
                await command(['gnome-extensions', 'disable', 'deskspace@stevenjaycohen.com']);
                await waitFor(() => !windows().includes(helper));
                check('disable closes only the metadata helper, leaving the browser open', windows().includes(files));
                const FilesMetadataWindow = helperController.constructor;
                const originalCall = FilesMetadataWindow.prototype._call;
                let openReceived = false;
                FilesMetadataWindow.prototype._call = async function (...args) {
                    const result = await originalCall.apply(this, args);
                    if (args[2] === 'Open') {
                        openReceived = true;
                        await delay(300);
                    }
                    return result;
                };
                try {
                    await command(['gnome-extensions', 'enable', 'deskspace@stevenjaycohen.com']);
                    await waitFor(() => openReceived);
                    const pendingHelper = extension.data.filesMetadataWindow;
                    await command(['gnome-extensions', 'disable', 'deskspace@stevenjaycohen.com']);
                    await pendingHelper._pending;
                    await waitFor(() => windows().filter(window => window.get_gtk_application_id() === 'org.gnome.Nautilus').length === 1);
                    check('disable during Files Open closes the late helper and preserves the browser', windows().includes(files) &&
                        pendingHelper._cancellable.is_cancelled() && pendingHelper._path === null && pendingHelper._window === null);
                } finally {
                    FilesMetadataWindow.prototype._call = originalCall;
                }
                await command(['gnome-extensions', 'enable', 'deskspace@stevenjaycohen.com']);
                await waitFor(desktop);
                const replacement = extension.data.filesMetadataWindow?._window;
                check('re-enable with an existing browser creates exactly one new hidden helper', replacement && replacement !== helper &&
                    replacement.skip_taskbar && !replacement.get_compositor_private().visible && windows().includes(files) &&
                    windows().filter(window => window.get_gtk_application_id() === 'org.gnome.Nautilus').length === 2);
                const desktopProcess = extension.data.currentProcess;
                const oldOwner = extension.data.filesMetadataWindow._owner;
                const filesPid = replacement.get_pid();
                if (filesPid <= 1)
                    throw new Error('Refusing to signal an invalid isolated Files PID');
                await command(['kill', '-KILL', String(filesPid)]);
                await waitFor(() => !windows().includes(replacement));
                check('force-quitting isolated Files leaves the desktop process running', desktop() &&
                    extension.data.currentProcess === desktopProcess);
                // With the previous service killed, this launcher can become
                // Nautilus's long-lived primary process. Wait for its windows,
                // rather than waiting for that process to exit.
                Gio.Subprocess.new(['nautilus', '--new-window', documents.get_path()], Gio.SubprocessFlags.NONE);
                const restored = await waitFor(() => extension.data.filesMetadataWindow?._window);
                check('a new Files process restores one hidden helper under its own bus owner', restored !== replacement &&
                    restored.skip_taskbar && !restored.get_compositor_private().visible &&
                    extension.data.filesMetadataWindow._owner !== oldOwner);
            }
            return;
        }
        if (GLib.getenv('DESKSPACE_TEST_CASE') === 'fade-toggle') {
            const settings = Main.extensionManager.lookup('deskspace@stevenjaycohen.com').stateObj.data.settings;
            for (const previous of [0, 2.5]) {
                await command(['gnome-extensions', 'disable', 'deskspace@stevenjaycohen.com']);
                await waitFor(() => surfaces().length === 0);
                settings.set_double('desktop-fade-duration', previous);
                settings.reset('desktop-fade-in');
                await command(['gnome-extensions', 'enable', 'deskspace@stevenjaycohen.com']);
                await waitFor(desktop);
                const extension = Main.extensionManager.lookup('deskspace@stevenjaycohen.com').stateObj;
                check(`Shell preserves legacy fade ${previous === 0 ? 'off' : 'on'}`,
                    settings.get_boolean('desktop-fade-in') === (previous > 0) &&
                    extension.data.workspaceBehaviors._components.find(component => component.key === 'desktop-fade-in').running === (previous > 0));
            }
            await command(['gnome-extensions', 'disable', 'deskspace@stevenjaycohen.com']);
            await waitFor(() => surfaces().length === 0);
            for (const previous of [0, 2.5]) {
                settings.set_double('desktop-fade-duration', previous);
                settings.reset('desktop-fade-in');
                await command(['gnome-extensions', 'prefs', 'deskspace@stevenjaycohen.com']);
                const preferences = await waitFor(() => windows().find(window => window.get_title() === 'Deskspace Settings'));
                check(`preferences preserve legacy fade ${previous === 0 ? 'off' : 'on'} without Desktop running`,
                    settings.get_user_value('desktop-fade-in') !== null && settings.get_boolean('desktop-fade-in') === (previous > 0));
                preferences.delete(global.get_current_time());
                await waitFor(() => !windows().includes(preferences));
            }
            settings.set_boolean('desktop-fade-in', false);
            await command(['gnome-extensions', 'enable', 'deskspace@stevenjaycohen.com']);
            await waitFor(desktop);
            check('an explicit new off setting overrides the old enabled duration', !settings.get_boolean('desktop-fade-in'));
            return;
        }
        if (GLib.getenv('DESKSPACE_TEST_CASE') === 'files-new-window-here') {
            const extension = Main.extensionManager.lookup('deskspace@stevenjaycohen.com').stateObj;
            const settings = extension.data.settings;
            const stateSettings = new Gio.Settings({schema_id: 'org.gnome.nautilus.window-state'});
            const browsers = () => windows().filter(window => window.get_gtk_application_id() === 'org.gnome.Nautilus' && !window.skip_taskbar);
            Gio.Subprocess.new(['gjs', '-m', GLib.getenv('DESKSPACE_TEST_WINDOW_SCRIPT')], Gio.SubprocessFlags.NONE);
            const other = await waitFor(() => windows().find(window => window.get_title() === 'Deskspace integration window'));
            const here = global.workspace_manager.get_workspace_by_index(1);
            other.change_workspace(here);
            Main.overview.hide();
            Main.activateWindow(other);
            await delay(700);
            const openMenu = async () => {
                Main.overview.show();
                await delay(500);
                const icon = Main.overview.dash._box.get_children().find(item =>
                    item.child?._delegate?.app?.get_id() === 'org.gnome.Nautilus.desktop')?.child._delegate;
                icon.popupMenu();
                const actions = icon.app.app_info.list_actions();
                const index = actions.indexOf('new-window');
                const item = index >= 0 ? icon._menu._actionSection._getMenuItems()[index] : icon._menu._newWindowItem;
                check('Files menu labels the action New Window Here', item.label.text === 'New Window Here');
                return item;
            };
            let previous = null;
            for (const keepFiles of [true, false]) {
                settings.set_boolean('open-files-on-desktop', true);
                settings.set_boolean('keep-files-on-workspace', keepFiles);
                stateSettings.set_boolean('maximized', true);
                Gio.Settings.sync();
                Main.activateWindow(other);
                await delay(400);
                const before = new Set(browsers());
                const item = await openMenu();
                const visited = [];
                let tracking = true;
                connections.push([global.workspace_manager, global.workspace_manager.connect('active-workspace-changed', () => {
                    if (tracking)
                        visited.push(global.workspace_manager.get_active_workspace());
                })]);
                item.activate(null);
                const browser = await waitFor(() => browsers().find(window => !before.has(window)));
                await waitFor(() => extension.data.filesDockActivation._requests.size === 0);
                await delay(700);
                tracking = false;
                check(`New Window Here stays on the selected workspace with keep-files ${keepFiles}`, browser.get_workspace() === here &&
                    global.workspace_manager.get_active_workspace() === here && global.display.focus_window === browser);
                check('Here never visits workspace 1 during browser startup', visited.every(workspace => workspace === here));
                check(`New Window Here overrides remembered maximization with keep-files ${keepFiles}`,
                    !browser.maximized_horizontally && !browser.maximized_vertically);
                check('Here keeps the first-browser preference enabled', settings.get_boolean('open-files-on-desktop'));
                if (previous)
                    check('Here leaves an existing maximized browser alone', previous.maximized_horizontally && previous.maximized_vertically);
                browser.maximize();
                await delay(700);
                previous = browser;
            }
            settings.set_boolean('open-files-on-desktop', false);
            Main.activateWindow(other);
            await delay(400);
            const item = await openMenu();
            const dock = extension.data.filesDockActivation;
            const nativeLabel = dock._menus.get(item).label;
            const requestType = extension.data.filesMetadataWindow.constructor;
            const originalCall = requestType.prototype._call;
            let sent = false;
            requestType.prototype._call = async function (...args) {
                const result = await originalCall.apply(this, args);
                if (args[2] === 'Open') { sent = true; await delay(300); }
                return result;
            };
            const before = new Set(browsers());
            try {
                item.activate(null);
                await waitFor(() => sent);
                const requests = [...dock._requests];
                await command(['gnome-extensions', 'disable', 'deskspace@stevenjaycohen.com']);
                await Promise.all(requests.map(request => request.promise));
                await waitFor(() => browsers().some(window => !before.has(window)));
                check('disable cancels Here placement but preserves the requested browser', dock._requests.size === 0 &&
                    requests.every(request => request.cancellable.is_cancelled()) && browsers().length > before.size);
                check('disable restores the original Files menu label', item.label.text === nativeLabel);
            } finally {
                requestType.prototype._call = originalCall;
            }
            return;
        }
        if (GLib.getenv('DESKSPACE_TEST_CASE') === 'desktop-shortcuts') {
            await delay(800);
            const keyboard = global.stage.get_context().get_backend().get_default_seat()
                .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
            const press = async (key, modifiers = [Clutter.KEY_Control_L]) => {
                Main.overview.hide();
                Main.activateWindow(desktop());
                await delay(250);
                for (const value of [...modifiers, key])
                    keyboard.notify_keyval(GLib.get_monotonic_time(), value, Clutter.KeyState.PRESSED);
                for (const value of [key, ...modifiers.slice().reverse()])
                    keyboard.notify_keyval(GLib.get_monotonic_time(), value, Clutter.KeyState.RELEASED);
                await delay(200);
            };
            const browsers = () => windows().filter(window => window.get_gtk_application_id() === 'org.gnome.Nautilus' && !window.skip_taskbar);
            await press(Clutter.KEY_n);
            await waitFor(() => browsers().length === 1);
            check('Ctrl+N on Desktop opens a Nautilus browser on workspace 1', browsers()[0].get_workspace()?.index() === 0);
            await press(Clutter.KEY_n);
            await waitFor(() => browsers().length === 2);
            check('Ctrl+N creates another browser instead of reusing the existing window', browsers().length === 2);
            await press(Clutter.KEY_N, [Clutter.KEY_Control_L, Clutter.KEY_Shift_L]);
            const folder = Gio.File.new_for_path(GLib.build_filenamev([GLib.getenv('DESKSPACE_TEST_DESKTOP'), 'New Folder']));
            await waitFor(() => folder.query_exists(null));
            check('Ctrl+Shift+N still creates a folder instead of a browser', browsers().length === 2);
            await delay(500);
            await press(Clutter.KEY_Escape, []);
            await press(Clutter.KEY_r);
            check('Ctrl+R leaves the desktop and existing browser windows operational',
                desktop()?.get_workspace()?.index() === 0 && browsers().length === 2 && folder.query_exists(null));
            return;
        }
        if (GLib.getenv('DESKSPACE_TEST_CASE') === 'files-identity') {
            await delay(800);
            const window = desktop();
            const app = Shell.WindowTracker.get_default().get_window_app(window);
            events.push({event: 'desktop identity', gtkAppId: window.get_gtk_application_id(),
                wmClass: window.get_wm_class(), shellAppId: app?.get_id()});
            check('desktop joins the native Files application', app?.get_id() === 'org.gnome.Nautilus.desktop');
            const extension = Main.extensionManager.lookup('deskspace@stevenjaycohen.com').stateObj;
            const process = extension.data.currentProcess;
            check('desktop retains authenticated ownership',
                process.query_window_belongs_to(window));
            check('GTK application ID remains Deskspace, not Nautilus',
                window.get_gtk_application_id() === 'com.stevenjaycohen.deskspace');
            Main.overview.hide();
            await delay(500);
            const first = global.workspace_manager.get_workspace_by_index(0);
            Main.wm.actionMoveWorkspace(global.workspace_manager.get_workspace_by_index(1));
            await delay(600);
            app.open_new_window(-1);
            const browser = await waitFor(() => windows().find(candidate => candidate.get_gtk_application_id() === 'org.gnome.Nautilus' && !candidate.skip_taskbar));
            await delay(600);
            check('Files New Window launches a real Nautilus browser', browser.get_pid() !== window.get_pid());
            check('first browser still opens on Desktop with Desktop already in the Files group', browser.get_workspace() === first);
            check('desktop and browser share one native application group',
                Shell.WindowTracker.get_default().get_window_app(browser) === app && app.get_windows().includes(window));
            check('launching Files does not replace the desktop process', extension.data.currentProcess === process);
            browser.maximize();
            await delay(500);
            check('Files maximize keeps the browser on Desktop', browser.get_workspace() === first);
            browser.unmaximize();
            await delay(500);
            Gio.Subprocess.new(['gjs', '-m', GLib.getenv('DESKSPACE_TEST_WINDOW_SCRIPT')], Gio.SubprocessFlags.NONE);
            const other = await waitFor(() => windows().find(candidate => candidate.get_title() === 'Deskspace integration window'));
            other.change_workspace(global.workspace_manager.get_workspace_by_index(1));
            Main.activateWindow(other);
            other.maximize();
            await delay(700);
            Main.overview.show();
            await delay(500);
            const dockItems = Main.overview.dash._box.get_children().filter(item =>
                item.child?._delegate?.app?.get_id() === 'org.gnome.Nautilus.desktop');
            check('Files stays visible in the dock with a browser', dockItems.some(item => item.visible));
            dockItems[0].child._delegate.emit('clicked', Clutter.BUTTON_PRIMARY);
            await delay(800);
            check('Files dock focuses Desktop on workspace 1 with a browser still open',
                global.workspace_manager.get_active_workspace() === first && global.display.focus_window === window &&
                !Main.overview.visible && windows().includes(browser));
            Main.overview.show();
            await delay(500);
            const otherApp = Shell.WindowTracker.get_default().get_window_app(other);
            const otherIcon = Main.overview.dash._box.get_children().find(item =>
                item.child?._delegate?.app?.get_id() === otherApp.get_id())?.child._delegate;
            let otherClicked = false;
            const otherClickId = otherIcon.connect('clicked', () => { otherClicked = true; });
            const pointer = global.stage.get_context().get_backend().get_default_seat()
                .create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
            const [iconX, iconY] = otherIcon.get_transformed_position();
            const [iconWidth, iconHeight] = otherIcon.get_transformed_size();
            pointer.notify_absolute_motion(GLib.get_monotonic_time(), iconX + iconWidth / 2, iconY + iconHeight / 2);
            await delay(150);
            pointer.notify_absolute_motion(GLib.get_monotonic_time(), iconX + iconWidth / 2, iconY + iconHeight / 2);
            await delay(150);
            pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
            await delay(100);
            pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
            await delay(800);
            if (!otherClicked) {
                // A new virtual pointer's first press can dismiss Overview
                // without reaching the icon. Only retry when no click fired.
                events.push({event: 'priming pointer did not reach the other app icon'});
                Main.overview.show();
                await delay(600);
                const [x, y] = otherIcon.get_transformed_position();
                const [width, height] = otherIcon.get_transformed_size();
                pointer.notify_absolute_motion(GLib.get_monotonic_time(), x + width / 2, y + height / 2);
                await delay(150);
                pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
                await delay(100);
                pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
                await delay(800);
            }
            otherIcon.disconnect(otherClickId);
            events.push({...state('other app dock clicked'), appId: otherApp.get_id(), focusTitle: global.display.focus_window?.get_title(),
                targetWorkspace: other.get_workspace()?.index(), clickReceived: otherClicked, pointer: global.get_pointer().slice(0, 2)});
            check('another app dock click still focuses its own window and workspace',
                global.display.focus_window === other && global.workspace_manager.get_active_workspace() === other.get_workspace() &&
                !Main.overview.visible);
            Main.overview.show();
            await delay(500);
            dockItems[0].child._delegate.emit('clicked', Clutter.BUTTON_MIDDLE);
            const extraBrowser = await waitFor(() => windows().find(candidate =>
                candidate.get_gtk_application_id() === 'org.gnome.Nautilus' && !candidate.skip_taskbar && candidate !== browser));
            check('Files dock middle-click still opens another browser window', windows().includes(extraBrowser));
            extraBrowser.delete(global.get_current_time());
            await waitFor(() => !windows().includes(extraBrowser));
            Main.overview.hide();
            browser.delete(global.get_current_time());
            await delay(700);
            check('closing the last browser leaves Desktop under Files',
                desktop() === window && app.get_windows().includes(window));
            Main.overview.show();
            await delay(500);
            check('Files stays visible in the dock with Desktop alone', Main.overview.dash._box.get_children().some(item =>
                item.visible && item.child?._delegate?.app?.get_id() === 'org.gnome.Nautilus.desktop'));
            Main.overview.hide();
            Main.activateWindow(other);
            await delay(700);
            Main.overview.show();
            await delay(600);
            const filesIcon = Main.overview.dash._box.get_children().find(item =>
                item.child?._delegate?.app?.get_id() === 'org.gnome.Nautilus.desktop')?.child._delegate;
            filesIcon.emit('clicked', Clutter.BUTTON_PRIMARY);
            await delay(800);
            events.push({...state('Files dock clicked from another occupied workspace'), focusTitle: global.display.focus_window?.get_title(),
                filesWindows: app.get_windows().map(candidate => ({title: candidate.get_title(), skip: candidate.skip_taskbar,
                    helper: Boolean(candidate._deskspaceMetadataHelper), workspace: candidate.get_workspace()?.index()}))});
            check('Files dock click in Overview returns to Desktop from another occupied workspace',
                global.workspace_manager.get_active_workspace() === first && !Main.overview.visible && global.display.focus_window === window);
            other.delete(global.get_current_time());
            Main.overview.hide();
            app.activate();
            await delay(500);
            events.push({event: 'Files activation with Desktop alone', focusTitle: global.display.focus_window?.get_title(),
                browserWindows: windows().filter(candidate => candidate.get_gtk_application_id() === 'org.gnome.Nautilus' && !candidate.skip_taskbar).length});
            check('native Files activation selects Desktop when no browser is open',
                global.display.focus_window === window && !windows().some(candidate => candidate.get_gtk_application_id() === 'org.gnome.Nautilus' && !candidate.skip_taskbar));
            app.open_new_window(-1);
            let reopened = await waitFor(() => windows().find(candidate => candidate.get_gtk_application_id() === 'org.gnome.Nautilus' && !candidate.skip_taskbar));
            check('Files New Window still works after closing the last browser', reopened.get_workspace() === first);
            app.request_quit();
            await delay(700);
            check('quitting Files closes browsers without terminating Desktop',
                !windows().some(candidate => candidate.get_gtk_application_id() === 'org.gnome.Nautilus' && !candidate.skip_taskbar) &&
                desktop() === window && extension.data.currentProcess === process);
            app.open_new_window(-1);
            reopened = await waitFor(() => windows().find(candidate => candidate.get_gtk_application_id() === 'org.gnome.Nautilus' && !candidate.skip_taskbar));
            await waitFor(() => extension.data.filesMetadataWindow?._window);
            check('Files reopening restores its hidden metadata helper', extension.data.filesMetadataWindow._window.skip_taskbar);
            await command(['gnome-extensions', 'disable', 'deskspace@stevenjaycohen.com']);
            await waitFor(() => surfaces().length === 0);
            check('disabling Desktop leaves Nautilus running under Files',
                windows().includes(reopened) && Shell.WindowTracker.get_default().get_window_app(reopened) === app);
            return;
        }
        check('desktop surface uses the native Files application identity',
            Shell.WindowTracker.get_default().get_window_app(desktop())?.get_id() ===
                'org.gnome.Nautilus.desktop');
        await delay(800);
        if (Main.overview.visible) {
            Main.overview.hide();
            await delay(500);
        }
        for (const [object, signal] of [[global.workspace_manager, 'active-workspace-changed'],
            [global.workspace_manager, 'workspace-switched'], [global.window_manager, 'switch-workspace'],
            [global.stage, 'notify::is-grabbed'], [Main.overview, 'showing'], [Main.overview, 'shown']]) {
            connections.push([object, object.connect(signal, () => events.push(state(signal)))]);
        }
        const first = global.workspace_manager.get_workspace_by_index(0);
        const empty = global.workspace_manager.get_workspace_by_index(1);
        check('Desktop starts on workspace 1', desktop().get_workspace() === first);
        check('primary desktop is not sticky', !desktop().is_on_all_workspaces());
        check('one desktop surface per virtual monitor', surfaces().length === Number(GLib.getenv('DESKSPACE_TEST_MONITORS')));
        events.push(state('before right navigation'));
        Main.wm.actionMoveWorkspace(empty);
        await delay(1200);
        events.push(state('after right navigation'));
        check('Overview opens over the selected empty workspace', Main.overview.visible &&
            global.workspace_manager.get_active_workspace() === empty &&
            Math.abs(state('selection').overviewWorkspace - empty.index()) < 0.01);
        const dockItems = Main.overview.dash._box.get_children().filter(item =>
            item.child?._delegate?.app?.get_id() === 'org.gnome.Nautilus.desktop');
        check('Files remains visible in the native dash', dockItems.some(item => item.visible));
        if (GLib.getenv('DESKSPACE_TEST_CASE') === 'reproduce')
            return;
        // Regression: dismissing Overview must not immediately reopen it.
        Main.overview.hide();
        await delay(700);
        check('Overview can be dismissed on an empty workspace', !Main.overview.visible);
        check('all desktop surfaces are absent from the empty workspace', surfaces().every(window =>
            !window.showing_on_its_workspace() || !window.get_compositor_private()?.visible));
        Main.wm.actionMoveWorkspace(first);
        await delay(600);
        check('occupied Desktop does not open Overview', !Main.overview.visible &&
            global.workspace_manager.get_active_workspace() === first);
        Main.wm.actionMoveWorkspace(empty);
        await delay(60);
        Main.wm.actionMoveWorkspace(first);
        await delay(800);
        check('rapid back-and-forth navigation respects the final workspace', !Main.overview.visible &&
            global.workspace_manager.get_active_workspace() === first);
        const settings = Main.extensionManager.lookup('deskspace@stevenjaycohen.com').stateObj.data.settings;
        settings.set_boolean('overview-on-empty-workspace', false);
        Main.wm.actionMoveWorkspace(empty);
        await delay(800);
        check('disabling empty-workspace Overview leaves the selected workspace visible', !Main.overview.visible &&
            global.workspace_manager.get_active_workspace() === empty);
        settings.set_boolean('overview-on-empty-workspace', true);
        Main.activateWindow(desktop());
        await delay(600);
        check('native Desktop activation returns to workspace 1', global.workspace_manager.get_active_workspace() === first);
        check('Desktop remains in native Alt-Tab', global.display.get_tab_list(Meta.TabList.NORMAL_ALL, null).includes(desktop()));
        check('bundled desktop is grouped under Files',
            Shell.WindowTracker.get_default().get_window_app(desktop())?.get_id() ===
                'org.gnome.Nautilus.desktop');
        check('desktop fade completes', desktop().get_compositor_private()?.opacity === 255);
        await command(['nautilus', '--new-window', GLib.getenv('DESKSPACE_TEST_DESKTOP')]);
        let files = await waitFor(() => windows().find(window => window.get_gtk_application_id() === 'org.gnome.Nautilus' && !window.skip_taskbar));
        await delay(600);
        check('first Files window opens on Desktop', files.get_workspace() === first);
        files.maximize();
        await delay(600);
        check('maximized Files stays on Desktop', files.get_workspace() === first && files.get_maximize_flags() !== 0);
        files.unmaximize();
        files.make_fullscreen();
        await delay(600);
        check('fullscreen Files stays on Desktop', files.get_workspace() === first && files.is_fullscreen());
        files.unmake_fullscreen();
        await delay(600);
        check('restored Files stays on Desktop', files.get_workspace() === first);
        // Keep the destination occupied during these tests; otherwise dynamic
        // workspaces may remove and replace the captured Workspace object.
        files.change_workspace(empty);
        Main.activateWindow(files);
        await delay(600);
        files.maximize();
        await delay(600);
        check('Files moved by the user stays on its other workspace when maximized', files.get_workspace() === empty);
        files.unmaximize();
        Main.activateWindow(desktop());
        await delay(600);
        Gio.Subprocess.new(['gjs', '-m', GLib.getenv('DESKSPACE_TEST_WINDOW_SCRIPT')], Gio.SubprocessFlags.NONE);
        const app = await waitFor(() => windows().find(window => window.get_title() === 'Deskspace integration window'));
        await delay(600);
        check('ordinary test app starts alongside Desktop', app.get_workspace() === desktop().get_workspace());
        app.maximize();
        await delay(800);
        // This option may reorder workspace objects. Compare current membership,
        // rather than a Workspace object captured before the reorder.
        check('ordinary maximized app separates from Desktop', app.get_workspace() !== desktop().get_workspace() &&
            desktop().get_workspace().index() === 0);
        app.unmaximize();
        await delay(800);
        app.maximize();
        await delay(800);
        // Make Deskspace the focus fallback, with another app still open on a
        // different workspace. Closing this window must prefer that app.
        files.change_workspace(desktop().get_workspace());
        Main.activateWindow(files);
        await delay(300);
        files.delete(global.get_current_time());
        await delay(600);
        check('closing Files on Desktop stays on workspace 1 with another app open',
            global.workspace_manager.get_active_workspace_index() === 0 && windows().includes(app));
        await command(['nautilus', '--new-window', GLib.getenv('DESKSPACE_TEST_DESKTOP')]);
        files = await waitFor(() => windows().find(window => window.get_gtk_application_id() === 'org.gnome.Nautilus' && !window.skip_taskbar));
        files.change_workspace(global.workspace_manager.get_workspace_by_index(global.workspace_manager.n_workspaces - 1));
        await delay(600);
        app.change_workspace(global.workspace_manager.get_workspace_by_index(
            global.workspace_manager.n_workspaces - 1));
        Main.activateWindow(desktop());
        await delay(300);
        Main.activateWindow(app);
        await delay(600);
        app.delete(global.get_current_time());
        await delay(800);
        check('closing an app prefers a remaining app on another workspace over Deskspace',
            global.display.focus_window === files && global.workspace_manager.get_active_workspace() === files.get_workspace());
        files.delete(global.get_current_time());
        await delay(800);
        check('closing the final Files window does not schedule close navigation',
            !Main.extensionManager.lookup('deskspace@stevenjaycohen.com').stateObj.data.x11Manager._closeFocusId);
        check('dynamic workspaces retain Desktop as workspace 1 after apps close', desktop().get_workspace().index() === 0);
        await command(['gnome-extensions', 'disable', 'deskspace@stevenjaycohen.com']);
        await waitFor(() => surfaces().length === 0);
        check('disable removes all owned desktop windows', surfaces().length === 0);
        await command(['gnome-extensions', 'prefs', 'deskspace@stevenjaycohen.com']);
        const preferences = await waitFor(() => windows().find(window => window.get_title() === 'Deskspace Settings'));
        await delay(600);
        check('Deskspace Settings opens while Deskspace is disabled', preferences.get_title() === 'Deskspace Settings' && surfaces().length === 0);
        preferences.delete(global.get_current_time());
        await command(['gnome-extensions', 'enable', 'deskspace@stevenjaycohen.com']);
        await waitFor(desktop);
        await delay(600);
        check('re-enable restores Desktop on workspace 1', desktop().get_workspace().index() === 0);
        check('Start on Deskspace completes when re-enabled from another workspace',
            global.workspace_manager.get_active_workspace_index() === 0 && !Main.overview.visible);
        await waitFor(() => surfaces().length === Number(GLib.getenv('DESKSPACE_TEST_MONITORS')));
        check('all monitor surfaces return after re-enable', surfaces().length === Number(GLib.getenv('DESKSPACE_TEST_MONITORS')));
        const extension = Main.extensionManager.lookup('deskspace@stevenjaycohen.com').stateObj;
        const oldProcess = extension.data.currentProcess;
        oldProcess.subprocess.force_exit();
        await waitFor(() => extension.data.currentProcess && extension.data.currentProcess !== oldProcess && desktop());
        await waitFor(() => surfaces().length === Number(GLib.getenv('DESKSPACE_TEST_MONITORS')));
        check('unexpected desktop termination restarts an authenticated client',
            extension.data.currentProcess.query_window_belongs_to(desktop()));
        const restartedProcess = extension.data.currentProcess;
        const oldWindow = desktop();
        const geometry = extension.getDesktopGeometry().recursiveUnpack();
        extension.data.actionGroup.change_action_state('desktopGeometry', new GLib.Variant('av',
            geometry.map(monitor => new GLib.Variant('a{sd}', {...monitor, width: monitor.width - 64}))));
        await waitFor(() => desktop() && desktop() !== oldWindow &&
            surfaces().length === Number(GLib.getenv('DESKSPACE_TEST_MONITORS')));
        check('monitor geometry recreates GTK grids without restarting the client',
            extension.data.currentProcess === restartedProcess);
        extension.updateDesktopGeometry();
        Gio.Subprocess.new(['nautilus', '--new-window', GLib.getenv('DESKSPACE_TEST_DESKTOP')], Gio.SubprocessFlags.NONE);
        await waitFor(() => windows().some(window => window.get_gtk_application_id() === 'org.gnome.Nautilus' && !window.skip_taskbar));
        await command(['gjs', '-m', GLib.getenv('DESKSPACE_TEST_COMPONENT_SCRIPT')]);
        const componentFile = Gio.File.new_for_path(GLib.build_filenamev([
            GLib.path_get_dirname(GLib.getenv('DESKSPACE_TEST_RESULTS')), 'components.json']));
        const [, contents] = componentFile.load_contents(null);
        checks.push(...JSON.parse(new TextDecoder().decode(contents)));

        // Delay GTK only in this disposable installed copy so each disable below
        // occurs before it can create a window. Always restore the ZIP's bytes.
        const entry = Gio.File.new_for_path(GLib.build_filenamev([extension.path, 'app/deskspace.js']));
        const [, original] = entry.load_contents(null);
        const originalMode = entry.query_info('unix::mode', Gio.FileQueryInfoFlags.NONE, null)
            .get_attribute_uint32('unix::mode') & 0o777;
        const script = new TextDecoder().decode(original);
        const slowScript = script.replace('    dingApp.run(ARGV);',
            '    { GLib.usleep(8000000); dingApp.run(ARGV); }');
        if (slowScript === script)
            throw new Error('Could not prepare the slow-start GTK fixture');
        let child = extension.data.currentProcess?.subprocess;
        await command(['gnome-extensions', 'disable', 'deskspace@stevenjaycohen.com']);
        if (child)
            await waitForExit(child);
        try {
            entry.replace_contents(new TextEncoder().encode(slowScript), null, false, Gio.FileCreateFlags.NONE, null);
            entry.set_attribute_uint32('unix::mode', originalMode, Gio.FileQueryInfoFlags.NONE, null);
            for (let cycle = 0; cycle < 3; cycle++) {
                await command(['gnome-extensions', 'enable', 'deskspace@stevenjaycohen.com']);
                const process = await waitFor(() => extension.data.currentProcess?.subprocess && extension.data.currentProcess);
                child = process.subprocess;
                const stream = process._dataInputStream;
                const token = extension.data.launchCancellable;
                check(`rapid cycle ${cycle + 1} reaches GTK startup before readiness`, process._waiting_for_windows !== 0);
                await command(['gnome-extensions', 'disable', 'deskspace@stevenjaycohen.com']);
                await waitForExit(child);
                await waitFor(() => stream.is_closed());
                check(`rapid cycle ${cycle + 1} releases its process, pipe, watchdog and launch request`,
                    token.is_cancelled() && process.cancellable === null && process.subprocess === null &&
                    process._launch_timer === 0 && !extension.data.currentProcess && !extension.data.launchDesktopId &&
                    surfaces().length === 0);
            }
            await command(['gnome-extensions', 'enable', 'deskspace@stevenjaycohen.com']);
            child = await waitFor(() => extension.data.currentProcess?.subprocess);
            await waitFor(() => extension.data.currentProcess === null);
            await waitForExit(child);
            await delay(250);
            check('startup watchdog failure leaves no process or retry loop',
                !extension.data.currentProcess && !extension.data.launchDesktopId && surfaces().length === 0);
        } finally {
            child = extension.data.currentProcess?.subprocess;
            await command(['gnome-extensions', 'disable', 'deskspace@stevenjaycohen.com']);
            if (child)
                await waitForExit(child);
            entry.replace_contents(original, null, false, Gio.FileCreateFlags.NONE, null);
            entry.set_attribute_uint32('unix::mode', originalMode, Gio.FileQueryInfoFlags.NONE, null);
        }
        await command(['gnome-extensions', 'enable', 'deskspace@stevenjaycohen.com']);
        await waitFor(() => desktop() && surfaces().length === Number(GLib.getenv('DESKSPACE_TEST_MONITORS')));
        check('a later enable recovers from failed startup on workspace 1', desktop().get_workspace().index() === 0 &&
            extension.data.currentProcess.query_window_belongs_to(desktop()));
    } catch (error) {
        checks.push({name: 'probe error', passed: false, error: error.message, stack: error.stack});
    } finally {
        for (const [object, id] of connections)
            object.disconnect(id);
        Gio.File.new_for_path(GLib.getenv('DESKSPACE_TEST_RESULTS')).replace_contents(
            new TextEncoder().encode(JSON.stringify({checks, events}, null, 2)), null, false,
            Gio.FileCreateFlags.REPLACE_DESTINATION, null);
    }
}
