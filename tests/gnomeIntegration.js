// SPDX-License-Identifier: GPL-3.0-only
// Test-only probe loaded into an isolated Shell; never installed in the release ZIP.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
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
const desktop = () => windows().find(window => window.get_gtk_application_id() === 'com.stevenjaycohen.deskspace' &&
    window.get_title() === 'Deskspace');
const surfaces = () => windows().filter(window => window.get_gtk_application_id() === 'com.stevenjaycohen.deskspace' &&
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

export async function run() {
    try {
        await waitFor(desktop);
        check('first desktop surface already has its registered application identity',
            Shell.WindowTracker.get_default().get_window_app(desktop())?.get_id() ===
                'com.stevenjaycohen.deskspace.desktop');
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
            item.child?._delegate?.app?.get_id() === 'com.stevenjaycohen.deskspace.desktop');
        check('Deskspace is hidden from the native dash', dockItems.every(item => !item.visible));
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
        check('bundled install retains the registered application ID',
            Shell.WindowTracker.get_default().get_window_app(desktop())?.get_id() ===
                'com.stevenjaycohen.deskspace.desktop');
        check('desktop fade completes', desktop().get_compositor_private()?.opacity === 255);
        await command(['nautilus', '--new-window', GLib.getenv('DESKSPACE_TEST_DESKTOP')]);
        const files = await waitFor(() => windows().find(window => window.get_gtk_application_id() === 'org.gnome.Nautilus'));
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
        app.delete(global.get_current_time());
        files.delete(global.get_current_time());
        await delay(800);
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
        await waitFor(() => windows().some(window => window.get_gtk_application_id() === 'org.gnome.Nautilus'));
        await command(['gjs', '-m', GLib.getenv('DESKSPACE_TEST_COMPONENT_SCRIPT')]);
        const componentFile = Gio.File.new_for_path(GLib.build_filenamev([
            GLib.path_get_dirname(GLib.getenv('DESKSPACE_TEST_RESULTS')), 'components.json']));
        const [, contents] = componentFile.load_contents(null);
        checks.push(...JSON.parse(new TextDecoder().decode(contents)));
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
