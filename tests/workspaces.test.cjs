// SPDX-License-Identifier: GPL-3.0-only
// Model tests execute the real modules with a small Mutter/Shell substitute.
// They do not replace validation in a GNOME 51 Wayland session.
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');

class Signals {
    constructor() { this.signals = new Map(); this.nextId = 1; }
    connect(name, fn) {
        const id = this.nextId++;
        this.signals.set(id, {name, fn});
        return id;
    }
    disconnect(id) { assert.ok(this.signals.delete(id)); }
    connectObject(...args) {
        const owner = args.pop();
        for (let i = 0; i < args.length; i += 2) {
            const id = this.connect(args[i], args[i + 1]);
            this.signals.get(id).owner = owner;
        }
    }
    disconnectObject(owner) {
        for (const [id, signal] of this.signals)
            if (signal.owner === owner) this.signals.delete(id);
    }
    emit(name, ...args) {
        for (const signal of [...this.signals.values()])
            if (signal.name === name) signal.fn(this, ...args);
    }
}

class Cancellable {
    constructor() { this.cancelled = false; }
    cancel() { this.cancelled = true; }
    is_cancelled() { return this.cancelled; }
}

async function fixture(activeIndex = 1, logConsole = console) {
    const workspaces = [{id: 0}, {id: 1}, {id: 2}];
    const manager = Object.assign(new Signals(), {
        active: workspaces[activeIndex],
        get_workspace_by_index: index => workspaces[index],
        get_active_workspace() { return this.active; },
    });
    const display = new Signals();
    const windowManager = new Signals();
    const windowGroup = new Signals();
    const stage = Object.assign(new Signals(), {is_grabbed: false});
    const actors = [];
    const timers = new Map();
    let timerId = 0;
    const held = [];
    const Meta = {WindowType: {NORMAL: 0, DESKTOP: 1}, TabList: {NORMAL_ALL: 0}, MaximizeFlags: {BOTH: 3},
        SizeChange: {MAXIMIZE: 1, UNMAXIMIZE: 2, FULLSCREEN: 3, UNFULLSCREEN: 4}};
    const GLib = {
        PRIORITY_LOW: 0, PRIORITY_DEFAULT: 0, PRIORITY_DEFAULT_IDLE: 200, SOURCE_REMOVE: false,
        timeout_add(_priority, _delay, fn) { timers.set(++timerId, fn); return timerId; },
        source_remove(id) { timers.delete(id); },
    };
    GLib.idle_add = (priority, fn) => GLib.timeout_add(priority, 0, fn);
    const overview = Object.assign(new Signals(), {
        visible: false, shown: 0,
        show() { this.visible = true; this.shown++; },
        hide() { this.visible = false; },
    });
    const extensionManager = Object.assign(new Signals(), {
        extensions: new Map(),
        lookup(uuid) { return this.extensions.get(uuid); },
    });
    const Main = {
        overview, extensionManager,
        activateWindow(window) { manager.active = window.get_workspace(); display.focus_window = window; },
        layoutManager: Object.assign(new Signals(), {primaryIndex: 0}),
        wm: {keepWorkspaceAlive: (workspace, duration) => held.push({workspace, duration})},
    };
    const context = vm.createContext({
        console: logConsole, print: logConsole.log, TextDecoder, TextEncoder,
        global: {workspace_manager: manager, display, window_manager: windowManager, window_group: windowGroup, stage,
            get_window_actors: () => [...actors], get_current_time: () => 123},
        setTimeout: (fn, delay) => GLib.timeout_add(0, delay, fn),
        clearTimeout: id => GLib.source_remove(id),
    });
    async function load(path, mocks, extraExports = '', dynamicModules = {}) {
        const module = new vm.SourceTextModule(readFileSync(resolve(__dirname, '..', path), 'utf8') + extraExports, {
            context,
            importModuleDynamically: async specifier => {
                if (!dynamicModules[specifier]) throw new Error(`Unexpected dynamic import: ${specifier}`);
                const exports = dynamicModules[specifier];
                const dependency = new vm.SyntheticModule(Object.keys(exports), function () {
                    for (const [key, value] of Object.entries(exports)) this.setExport(key, value);
                }, {context});
                await dependency.link(() => {});
                await dependency.evaluate();
                return dependency;
            },
        });
        await module.link(specifier => {
            const exports = mocks[specifier] || (specifier === 'gettext'
                ? {default: {domain: () => ({gettext: text => text})}} : specifier === './overviewBackground.js'
                ? {OverviewBackground: class {}} : specifier === './backendProtocol.js'
                    ? {BACKEND_INTERFACE_VERSION: 2, BACKEND_INCOMPATIBLE_EXIT_STATUS: 78,
                        BACKEND_APPLICATION_ID: 'com.stevenjaycohen.deskspace'}
                    : specifier === './filesMetadataWindow.js'
                        ? {FilesMetadataWindow: class {enable() { return Promise.resolve(); } disable() {}}}
                    : specifier === './desktopApplication.js'
                        ? {findDesktopApplication: async () => ({argv: ['desktop']}), registerDesktopApplication: async () => {}} : {default: {}});
            if (specifier === './desktopDock.js')
                exports.FilesDockActivation ??= class { enable() {} disable() {} };
            return new vm.SyntheticModule(Object.keys(exports), function () {
                for (const [key, value] of Object.entries(exports)) this.setExport(key, value);
            }, {context});
        });
        await module.evaluate();
        return module.namespace;
    }
    const {EmulateX11WindowType} = await load('emulateX11WindowType.js', {
        'gi://GLib': {default: GLib}, 'gi://Meta': {default: Meta},
        'resource:///org/gnome/shell/ui/main.js': Main,
    });
    const emulator = new EmulateX11WindowType();
    emulator.setMonitorData([
        {x: 0, y: 0, windowMarginLeft: 0, windowMarginTop: 30},
        {x: 1920, y: 0, windowMarginLeft: 0, windowMarginTop: 0},
    ]);
    emulator.setWaylandClient({query_window_belongs_to: window => window.owned});
    emulator.enable();
    let nextWindowId = 0;
    Object.assign(manager, {
        get_n_workspaces: () => workspaces.length,
        get_active_workspace_index: () => workspaces.indexOf(manager.active),
        reorders: 0,
        reorder_workspace(workspace, index) {
            this.reorders++;
            workspaces.splice(workspaces.indexOf(workspace), 1);
            workspaces.splice(index, 0, workspace);
            this.emit('workspaces-reordered');
        },
    });
    display.get_workspace_manager = () => manager;
    display.get_tab_list = () => actors.map(actor => actor.get_meta_window());
    display.get_primary_monitor = () => 0;
    for (const workspace of workspaces) {
        workspace.index = () => workspaces.indexOf(workspace);
        workspace.list_windows = () => actors.map(actor => actor.get_meta_window())
            .filter(window => window.is_on_all_workspaces() || window.workspace === workspace);
        Object.defineProperty(workspace, 'n_windows', {get: () => workspace.list_windows().length});
    }
    class Window extends Signals {
        constructor(title = 'Deskspace', secondary = false, owned = true) {
            super();
            Object.assign(this, {id: ++nextWindowId, title, secondary, owned, type: 0, workspace: manager.active,
                requestedSticky: false, skip_taskbar: false, inhibits: 0, lowered: 0,
                minimized: false, fullscreen: false, above: false, maximized: 0});
            actors.push({get_meta_window: () => this});
        }
        get_title() { return this.title; }
        get_id() { return this.id; }
        get window_type() { return this.type; }
        get maximized_horizontally() { return Boolean(this.maximized & 1); }
        get maximized_vertically() { return Boolean(this.maximized & 2); }
        get_monitor() { return this.secondary ? 1 : 0; }
        get_display() { return display; }
        get_compositor_private() { return actors.find(actor => actor.get_meta_window() === this); }
        get_transient_for() { return this.transient || null; }
        has_focus() { return Boolean(this.focused); }
        is_skip_taskbar() { return this.skip_taskbar; }
        is_always_on_all_workspaces() { return this.type === 1; }
        showing_on_its_workspace() { return !this.minimized && !this.inhibits; }
        get_work_area_for_monitor() { return {equal: () => true}; }
        change_workspace_by_index(index) { this.change_workspace(workspaces[index]); }
        get_window_type() { return this.type; }
        set_type(type) { this.type = type; }
        is_on_all_workspaces() { return this.type === 1 || this.requestedSticky || this.secondary; }
        get_workspace() { return this.is_on_all_workspaces() ? manager.active : this.workspace; }
        change_workspace(workspace) {
            if (!this.is_on_all_workspaces()) this.workspace = workspace;
            this.emit('workspace-changed');
        }
        stick() { this.requestedSticky = true; this.emit('notify::on-all-workspaces'); }
        unstick() {
            if (this.requestedSticky) {
                this.requestedSticky = false;
                this.emit('notify::on-all-workspaces');
            }
        }
        inhibit_mapped() { this.inhibits++; }
        uninhibit_mapped() { assert.ok(this.inhibits > 0); this.inhibits--; }
        hide_from_window_list() { this.skip_taskbar = true; }
        show_in_window_list() { this.skip_taskbar = false; }
        lower() {
            this.lowered++;
            const i = actors.findIndex(actor => actor.get_meta_window() === this);
            actors.unshift(...actors.splice(i, 1));
        }
        is_above() { return this.above; }
        make_above() { this.above = true; this.emit('notify::above'); }
        unmake_above() { this.above = false; this.emit('notify::above'); }
        unminimize() { this.minimized = false; this.emit('notify::minimized'); }
        is_fullscreen() { return this.fullscreen; }
        unmake_fullscreen() { this.fullscreen = false; this.emit('notify::fullscreen'); }
        get_maximize_flags() { return this.maximized; }
        unmaximize(...args) {
            assert.equal(args.length, 0, 'GNOME 51 unmaximize takes no arguments');
            this.maximized = 0;
            this.emit('notify::maximized-horizontally');
        }
        move_frame(_user, x, y) { this.position = [x, y]; }
    }
    return {emulator, workspaces, manager, display, actors, timers, held, Window, load,
        windowManager, windowGroup, stage, Meta, GLib, Main,
        add(window) { display.emit('window-created', window); return window; },
        switchTo(index) { manager.active = workspaces[index]; manager.emit('active-workspace-changed'); },
        flush() {
            const pending = [...timers.values()];
            timers.clear();
            pending.forEach(fn => fn());
        },
    };
}

test('closing the active app prefers a surviving workspace over Deskspace', async () => {
    const f = await fixture(1);
    const desktop = f.add(new f.Window());
    const closing = new f.Window('Editor', false, false);
    const onDesktop = new f.Window('Browser', false, false);
    onDesktop.workspace = f.workspaces[0];
    const remaining = new f.Window('Terminal', false, false);
    remaining.workspace = f.workspaces[2];
    f.display.focus_window = closing;
    f.windowManager.emit('destroy', {meta_window: closing});
    // Mutter may briefly give focus to its normal desktop window as it closes.
    f.display.focus_window = desktop;
    f.flush();
    assert.equal(f.manager.active, f.workspaces[2]);
    assert.equal(f.display.focus_window, remaining);
    assert.equal(f.manager.reorders, 0);
    assert.equal(onDesktop.workspace, f.workspaces[0]);
    f.emulator.disable();
});

test('closing Files stays on its workspace while other workspaces are occupied', async () => {
    for (const activeIndex of [0, 1, 2]) {
        for (const identity of ['get_gtk_application_id', 'get_wm_class']) {
            const f = await fixture(activeIndex);
            const desktop = f.add(new f.Window());
            const closing = new f.Window('Files', false, false);
            closing[identity] = () => 'org.gnome.Nautilus';
            const remaining = new f.Window('Terminal', false, false);
            remaining.workspace = f.workspaces[(activeIndex + 1) % 3];
            f.flush();
            f.display.focus_window = closing;
            f.windowManager.emit('destroy', {meta_window: closing});
            assert.equal(f.timers.size, 0, 'Files must not schedule close navigation');
            f.display.focus_window = desktop;
            f.flush();
            assert.equal(f.manager.active, f.workspaces[activeIndex]);
            assert.equal(f.display.focus_window, desktop);
            assert.equal(remaining.workspace, f.workspaces[(activeIndex + 1) % 3]);
            f.emulator.disable();
        }
    }
});

test('closing the final app returns to Deskspace without changing its Alt-Tab entry', async () => {
    const f = await fixture(1);
    const desktop = f.add(new f.Window());
    const closing = new f.Window('Editor', false, false);
    f.display.focus_window = closing;
    f.windowManager.emit('destroy', {meta_window: closing});
    f.display.focus_window = null;
    f.flush();
    assert.equal(f.display.focus_window, desktop);
    assert.equal(f.manager.active, f.workspaces[0]);
    assert.equal(desktop.skip_taskbar, false);
    f.emulator.disable();
});

test('a minimized app on another workspace still counts as open after a close', async () => {
    const f = await fixture(1);
    f.add(new f.Window());
    const closing = new f.Window('Editor', false, false);
    const remaining = new f.Window('Terminal', false, false);
    remaining.workspace = f.workspaces[2];
    remaining.minimized = true;
    f.windowManager.emit('destroy', {meta_window: closing});
    f.display.focus_window = null;
    f.flush();
    assert.equal(f.display.focus_window, remaining);
    assert.equal(f.manager.active, f.workspaces[2]);
    f.emulator.disable();
});

test('background closes and explicit application focus do not trigger workspace jumps', async () => {
    const f = await fixture(1);
    f.add(new f.Window());
    f.flush();
    const closing = new f.Window('Editor', false, false);
    closing.workspace = f.workspaces[2];
    f.windowManager.emit('destroy', {meta_window: closing});
    assert.equal(f.timers.size, 0);
    closing.workspace = f.workspaces[1];
    f.windowManager.emit('destroy', {meta_window: closing});
    const selected = new f.Window('Terminal', false, false);
    f.display.focus_window = selected;
    f.flush();
    assert.equal(f.display.focus_window, selected);
    assert.equal(f.manager.active, f.workspaces[1]);
    f.emulator.disable();
});

test('disable cancels pending close navigation and disconnects its handler', async () => {
    const f = await fixture(1);
    f.add(new f.Window());
    f.flush();
    const closing = new f.Window('Editor', false, false);
    f.windowManager.emit('destroy', {meta_window: closing});
    assert.equal(f.timers.size, 1);
    f.emulator.disable();
    assert.equal(f.timers.size, 0);
    assert.equal(f.windowManager.signals.size, 0);
    f.flush();
    assert.equal(f.manager.active, f.workspaces[1]);
});

test('disable cancels positioning queued reentrantly by move_frame', async () => {
    const f = await fixture();
    const desktop = f.add(new f.Window());
    desktop.move_frame = () => desktop.emit('position-changed');
    f.flush();
    assert.equal(f.timers.size, 1, 'position-changed queued another positioning source');
    f.emulator.disable();
    assert.equal(f.timers.size, 0, 'the reentrant source must still be owned at disable');
    f.flush();
});

test('primary surface stays on workspace 1 and remains available to native Alt-Tab', async () => {
    const f = await fixture();
    const desktop = f.add(new f.Window());
    assert.equal(desktop.get_window_type(), 0);
    assert.equal(desktop.workspace, f.workspaces[0]);
    assert.equal(desktop.skip_taskbar, false);
    assert.equal(desktop.is_on_all_workspaces(), false);
    for (const i of [2, 0, 1, 0]) {
        f.switchTo(i);
        assert.equal(desktop.workspace, f.workspaces[0]);
        assert.equal(desktop.inhibits, 0);
    }
    f.flush();
    assert.deepEqual(desktop.position, [0, 30]);
});

test('secondary surfaces are inhibited immediately until GTK unmaps them', async () => {
    const f = await fixture(0);
    const secondary = f.add(new f.Window('Deskspace Monitor 2', true));
    assert.equal(secondary.skip_taskbar, true);
    for (const i of [1, 2, 1]) {
        f.switchTo(i);
        assert.equal(secondary.inhibits, 1, 'inhibition must not accumulate');
    }
    f.switchTo(0);
    assert.equal(secondary.inhibits, 0);
    f.switchTo(1);
    secondary.emit('unmanaged');
    assert.equal(secondary.customJS_ding, null);
    assert.equal(f.emulator._windowList.length, 0);
    assert.equal(secondary.signals.size, 0);
});

test('desktop is repaired after workspace moves, stick, minimize, maximize, and fullscreen', async () => {
    const f = await fixture();
    const desktop = f.add(new f.Window());
    desktop.change_workspace(f.workspaces[2]);
    assert.equal(desktop.workspace, f.workspaces[0]);
    desktop.stick();
    assert.equal(desktop.is_on_all_workspaces(), false);
    assert.equal(desktop.inhibits, 0);
    desktop.make_above();
    assert.equal(desktop.above, false);
    for (const [property, signal] of [['minimized', 'minimized'], ['fullscreen', 'fullscreen'],
        ['maximized', 'maximized-horizontally']]) {
        desktop[property] = true;
        desktop.emit(`notify::${signal}`);
        assert.equal(Boolean(desktop[property]), false);
    }
});

test('stack repair lowers only desktop surfaces and converges with multiple monitors', async () => {
    const f = await fixture(0);
    const primary = f.add(new f.Window());
    const secondary = f.add(new f.Window('Deskspace Monitor 2', true));
    const app = new f.Window('Editor', false, false);
    f.actors.unshift(f.actors.pop());
    f.display.emit('restacked');
    assert.equal(f.actors.at(-1).get_meta_window(), app);
    const lowers = primary.lowered + secondary.lowered;
    f.display.emit('restacked');
    assert.equal(primary.lowered + secondary.lowered, lowers);
    assert.equal(app.lowered, 0);
});

test('workspace reorder follows index 0 without moving application windows', async () => {
    const f = await fixture(0);
    const desktop = f.add(new f.Window());
    const app = new f.Window('Editor', false, false);
    const oldWorkspace = app.workspace;
    f.workspaces.reverse();
    f.manager.emit('workspaces-reordered');
    assert.equal(desktop.workspace, f.workspaces[0]);
    assert.equal(app.workspace, oldWorkspace);
});

test('ownership gate and auxiliary DING dialogs retain upstream behavior', async () => {
    const f = await fixture(0);
    const foreign = f.add(new f.Window('Deskspace', false, false));
    assert.equal(foreign.customJS_ding, undefined);
    const dialog = f.add(new f.Window('Settings  '));
    assert.equal(dialog.above, true);
    assert.equal(dialog.requestedSticky, true);
    assert.equal(dialog.customJS_ding._desktopConfigured, false);
});

test('disable removes handlers, positioning sources, and owned inhibition; re-enable works', async () => {
    const f = await fixture();
    const primary = f.add(new f.Window());
    const secondary = f.add(new f.Window('Deskspace Monitor 2', true));
    f.emulator.disable();
    assert.equal(f.manager.signals.size, 0);
    assert.equal(f.display.signals.size, 0);
    assert.equal(f.timers.size, 0);
    assert.equal(primary.signals.size, 0);
    assert.equal(secondary.signals.size, 0);
    assert.equal(secondary.inhibits, 0);
    f.emulator.enable();
    f.add(new f.Window());
    assert.equal(f.emulator._windowList.length, 1);
    assert.ok(f.held.every(({workspace}) => workspace === f.workspaces[0]));
});

test('GTK secondary visibility preserves grids; primary stays mapped for workspace retention', async () => {
    const f = await fixture();
    const {DesktopGrid} = await f.load('app/desktopGrid.js', {
        'gi://GObject': {default: {registerClass() {}}},
        'gi://Gtk?version=4.0': {default: {Widget: class {}}},
        './signalManager.js': {SignalManager: class {}},
    });
    const grid = Object.create(DesktopGrid.prototype);
    grid._asDesktop = true;
    grid._desktopManager = {_primaryIndex: 0};
    grid._desktopDescription = {monitorIndex: 1};
    grid._window = {set_visible(visible) { this.visible = visible; }};
    const originalWindow = grid._window;
    for (const active of [false, true, false, true]) {
        grid.setWorkspaceVisible(active);
        assert.equal(grid._window.visible, active);
        assert.equal(grid._window, originalWindow);
    }
    grid._desktopDescription.monitorIndex = 0;
    grid.setWorkspaceVisible(false);
    assert.equal(grid._window.visible, true);
    grid._asDesktop = false;
    grid._desktopDescription.monitorIndex = 1;
    grid.setWorkspaceVisible(false);
    assert.equal(grid._window.visible, true, 'standalone windows are unaffected');
});

test('changing the primary monitor rebuilds the Desktop window even with unchanged geometry', async () => {
    const f = await fixture();
    const {DesktopManager} = await f.load('app/desktopManager.js', {});
    const manager = Object.create(DesktopManager.prototype);
    manager._primaryIndex = 0;
    manager._desktopList = [{monitorIndex: 0, primaryMonitor: 0}, {monitorIndex: 1, primaryMonitor: 0}];
    let rebuilt = 0;
    manager._createGridWindows = () => rebuilt++;
    manager._updateDesktop = async () => {};
    manager.updateGridWindows([{monitorIndex: 0, primaryMonitor: 1}, {monitorIndex: 1, primaryMonitor: 1}]);
    assert.equal(manager._primaryIndex, 1);
    assert.equal(rebuilt, 1);
    manager.updateGridWindows([{monitorIndex: 0, primaryMonitor: 1}, {monitorIndex: 1, primaryMonitor: 1}]);
    assert.equal(rebuilt, 1, 'identical geometry does not rebuild grids');
});

async function keyboardFixture() {
    const f = await fixture();
    const calls = [];
    const Gdk = {ModifierType: {CONTROL_MASK: 1, SHIFT_MASK: 2, MOD1_MASK: 4}, CURRENT_TIME: 0,
        KEY_n: 110, KEY_N: 78, KEY_o: 111, KEY_O: 79, KEY_i: 105, KEY_I: 73,
        KEY_r: 114, KEY_R: 82, KEY_z: 122, KEY_Z: 90, keyval_to_unicode: value => value};
    const {DesktopManager} = await f.load('app/desktopManager.js', {
        'gi://Gdk?version=4.0': {default: Gdk},
        './dbusUtils.js': {RemoteFileOperations: {ShowItemPropertiesRemote: (...args) => calls.push(['properties', ...args])}},
    });
    const manager = Object.create(DesktopManager.prototype);
    Object.assign(manager, {_popupCounter: 0, ignoreKeys: [],
        mainApp: {activate_action: (...args) => calls.push(['action', ...args])},
        getCurrentSelection: uris => uris ? ['file:///test'] : [{doOpen: time => calls.push(['open', time])}],
        _updateDesktop: async () => calls.push(['refresh']),
        scanForFiles: text => { calls.push(['search', text]); return false; },
    });
    return {manager, calls, Gdk};
}

test('Nautilus desktop shortcuts dispatch actions without starting filename search', async () => {
    const {manager, calls, Gdk} = await keyboardFixture();
    for (const key of [Gdk.KEY_n, Gdk.KEY_N, Gdk.KEY_o, Gdk.KEY_i, Gdk.KEY_r])
        assert.equal(manager.onKeyPress(key, 0, Gdk.ModifierType.CONTROL_MASK, {}, 123), true);
    assert.deepEqual(calls, [['action', 'new-window', null], ['action', 'new-window', null],
        ['open', 123], ['properties', ['file:///test'], 0], ['refresh']]);
    assert.equal(manager.searchString, undefined);
});

test('unhandled modifier shortcuts pass through; plain typing and popup guards are preserved', async () => {
    const {manager, calls, Gdk} = await keyboardFixture();
    for (const state of [3, 4, 5])
        assert.equal(manager.onKeyPress(Gdk.KEY_n, 0, state, {}, 0), false);
    assert.equal(calls.length, 0, 'Ctrl+Shift+N must remain available to the New Folder accelerator');
    assert.equal(manager.onKeyPress(Gdk.KEY_n, 0, 0, {}, 0), true);
    assert.deepEqual(calls, [['search', 'n']]);
    manager._popupCounter = 1;
    assert.equal(manager.onKeyPress(Gdk.KEY_n, 0, 1, {}, 0), false);
    assert.equal(calls.length, 1);
});

test('keyboard undo and redo use the registered file-operation actions', async () => {
    const {manager, calls, Gdk} = await keyboardFixture();
    assert.equal(manager.onKeyPress(Gdk.KEY_z, 0, 1, {}, 0), true);
    assert.equal(manager.onKeyPress(Gdk.KEY_Z, 0, 3, {}, 0), true);
    assert.deepEqual(calls, [['action', 'undo', null], ['action', 'redo', null]]);
});

test('New Window registers Ctrl+N, launches Nautilus and reports launch failures', async () => {
    const errors = [];
    const f = await fixture(1, {...console, error: (...args) => errors.push(args)});
    const actions = new Map();
    const launches = [];
    const notifications = [];
    let failure = null;
    const context = {set_timestamp(value) { assert.equal(value, 0); }};
    const {DesktopMenu} = await f.load('app/desktopMenu.js', {
        './menuHelper.js': {MenuHelper: class {}},
        'gi://GioUnix': {default: {DesktopAppInfo: {new(id) {
            assert.equal(id, 'org.gnome.Nautilus.desktop');
            if (failure === 'missing') return null;
            return {launch_action(action, launchContext) {
                if (failure) throw new Error(failure);
                launches.push([action, launchContext]);
            }};
        }}}},
        'gi://Gdk?version=4.0': {default: {CURRENT_TIME: 0,
            Display: {get_default: () => ({get_app_launch_context: () => context})}}},
    });
    const menu = Object.create(DesktopMenu.prototype);
    menu._desktopManager = {};
    menu._dbusManager = {doNotify: (...args) => notifications.push(args)};
    menu._addNewAction = (name, accels, callback) => { actions.set(name, {accels, callback}); return {}; };
    menu._addNewActionBoolean = menu._addNewActionSelection = () => {};
    menu._addActions();
    assert.deepEqual(Array.from(actions.get('new-window').accels), ['<Control>n']);
    assert.deepEqual(Array.from(actions.get('new-folder').accels), ['<Control><Shift>n']);
    actions.get('new-window').callback();
    assert.deepEqual(launches, [['new-window', context]]);
    for (const reason of ['missing', 'launch failed']) {
        failure = reason;
        assert.doesNotThrow(() => actions.get('new-window').callback());
    }
    assert.equal(notifications.length, 2);
    assert.match(notifications[0][1], /descriptor is unavailable/);
    assert.match(notifications[1][1], /launch failed/);
    assert.equal(errors.length, 2);
});

test('D-Bus initial state and transitions reach the GTK grids without replacing them', async () => {
    const f = await fixture();
    const control = new Signals();
    control.get_action_state = () => ({get_boolean: () => false});
    control.list_actions = () => control.emit('action-added', 'desktopWorkspaceActive');
    const {DesktopManager} = await f.load('app/desktopManager.js', {
        './dbusUtils.js': {extensionControl: control},
    });
    const manager = Object.create(DesktopManager.prototype);
    const visibility = [];
    const grid = {setWorkspaceVisible: active => visibility.push(active)};
    manager._desktops = [grid];
    manager._dbusAdvertiseUpdate();
    assert.equal(manager.desktopWorkspaceActive, false);
    control.emit('action-state-changed', 'desktopWorkspaceActive', {get_boolean: () => true});
    control.emit('action-state-changed', 'desktopWorkspaceActive', {get_boolean: () => false});
    assert.deepEqual(visibility, [false, true, false]);
    assert.equal(manager._desktops[0], grid);
});

test('extension initializes during Shell startup and releases its completion listener', async () => {
    const f = await fixture();
    const layoutManager = new Signals();
    layoutManager._startingUp = true;
    const {default: Extension} = await f.load('extension.js', {
        'gi://Gio': {default: {Cancellable}},
        'resource:///org/gnome/shell/extensions/extension.js': {Extension: class {}},
        'resource:///org/gnome/shell/ui/main.js': {layoutManager},
        './emulateX11WindowType.js': {EmulateX11WindowType: class {disable() {} setWaylandClient() {}}},
        './visibleArea.js': {VisibleArea: class {disable() {}}},
        './workspaceBehaviors.js': {WorkspaceBehaviors: class {}, FilesWorkspaceBehavior: class {}},
        './overviewStyle.js': {OverviewStyle: class {}},
        './desktopDock.js': {DesktopDock: class {}},
    });
    const extension = new Extension({});
    let starts = 0;
    extension.innerEnable = () => starts++;
    extension.enable();
    assert.equal(starts, 1, 'GTK setup must not wait for Shell startup completion');
    assert.equal(layoutManager.signals.size, 1);
    layoutManager._startingUp = false;
    layoutManager.emit('startup-complete');
    assert.equal(starts, 1);
    assert.equal(layoutManager.signals.size, 0);
    extension.disable();
    layoutManager._startingUp = true;
    extension.enable();
    const token = extension.data.launchCancellable;
    assert.equal(starts, 2);
    extension.disable();
    assert.equal(token.is_cancelled(), true);
    assert.equal(layoutManager.signals.size, 0);
    layoutManager._startingUp = false;
    layoutManager.emit('startup-complete');
    assert.equal(starts, 2, 'a disabled cycle must not run after Shell startup');
});

async function behaviorsFixture(activeIndex = 0, primaryOnly = true) {
    const f = await fixture(activeIndex);
    f.Main.activateWindow = (window, _time, workspaceIndex) => {
        f.manager.active = workspaceIndex === undefined ? window.workspace : f.workspaces[workspaceIndex];
        window.focused = true;
    };
    const {MaximizeWorkspaceBehavior} = await f.load('maximizeWorkspace.js', {
        'gi://Meta': {default: f.Meta},
        'gi://Gio': {default: {Settings: class { get_boolean() { return primaryOnly; } }}},
        'resource:///org/gnome/shell/ui/main.js': f.Main,
    });
    const behaviors = await f.load('workspaceBehaviors.js', {
        'gi://GLib': {default: f.GLib},
        'gi://Meta': {default: f.Meta},
        'resource:///org/gnome/shell/ui/main.js': f.Main,
        'resource:///org/gnome/shell/misc/extensionUtils.js': {ExtensionState: {ACTIVE: 1, ACTIVATING: 8, INACTIVE: 2}},
        './maximizeWorkspace.js': {MaximizeWorkspaceBehavior},
        './windowAttentionBell.js': {WindowAttentionBell: class { enable() {} disable() {} }},
        './desktopDock.js': {DesktopDock: class { enable() {} disable() {} }},
        './desktopFade.js': {DesktopFade: class { enable() {} disable() {} }},
    });
    const settings = Object.assign(new Signals(), {
        values: {'maximize-windows-to-workspace': true, 'overview-on-empty-workspace': true,
            'window-attention-system-bell': false, 'keep-files-on-workspace': true,
            'open-files-on-desktop': false, 'hide-desktop-from-dock': false, 'desktop-fade-in': false},
        get_boolean(key) { return this.values[key]; },
        set_boolean(key, value) { this.values[key] = value; this.emit(`changed::${key}`, key); },
        get_double(key) { return this.values[key]; },
        set_double(key, value) { this.values[key] = value; this.emit(`changed::${key}`, key); },
    });
    return {...f, ...behaviors, MaximizeWorkspaceBehavior, settings};
}

test('first-browser policy honors Here decisions and cancels deferred placement on disable', async () => {
    for (const mode of ['here', 'ordinary', 'disabled']) {
        const f = await behaviorsFixture(2);
        const behavior = new f.FilesWorkspaceBehavior();
        behavior.enable();
        const browser = new f.Window('Home', false, false);
        browser.get_gtk_application_id = () => 'org.gnome.Nautilus';
        let finish;
        browser._deskspaceNewWindowHerePending = new Promise(resolve => { finish = resolve; });
        f.windowManager.emit('map', {meta_window: browser});
        assert.equal(browser.workspace, f.workspaces[2]);
        if (mode === 'disabled') behavior.disable();
        finish(mode === 'here');
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(browser.workspace, f.workspaces[mode === 'ordinary' ? 0 : 2]);
        if (mode !== 'disabled') behavior.disable();
    }
});

test('unrelated maximized windows resume their map policy after a Here decision', async () => {
    for (const mode of ['here', 'ordinary', 'disabled']) {
        const f = await behaviorsFixture(1);
        const behavior = new f.MaximizeWorkspaceBehavior(f.settings);
        f.settings.values['keep-files-on-workspace'] = false;
        const window = new f.Window('Home', false, false);
        window.get_gtk_application_id = () => 'org.gnome.Nautilus';
        window.maximized = 3;
        let finish;
        window._deskspaceNewWindowHerePending = new Promise(resolve => { finish = resolve; });
        behavior.window_manager_map({meta_window: window});
        if (mode === 'disabled') behavior._resetState();
        delete window._deskspaceNewWindowHerePending;
        finish(mode === 'here');
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(Boolean(behavior._windowidsPendingStartup[window.get_id()]), mode === 'ordinary');
    }
});

test('a Files-grouped desktop does not count as an existing browser', async () => {
    const f = await behaviorsFixture(2);
    const desktop = f.add(new f.Window());
    desktop.get_gtk_application_id = () => 'com.stevenjaycohen.deskspace';
    desktop.get_wm_class = () => 'org.gnome.Nautilus';
    const behavior = new f.FilesWorkspaceBehavior();
    behavior.enable();
    f.manager.active = f.workspaces[2];
    const files = new f.Window('Home', false, false);
    files.get_gtk_application_id = () => 'org.gnome.Nautilus';
    f.windowManager.emit('map', {meta_window: files});
    assert.equal(files.workspace, f.workspaces[0]);
    assert.equal(behavior._windows.has(desktop), false);
    const maximize = new f.MaximizeWorkspaceBehavior(f.settings);
    assert.equal(maximize._isFilesWindow(desktop), false);
    assert.equal(maximize._isFilesWindow(files), true);
    behavior.disable();
    f.emulator.disable();
});

test('first Files window opens on Desktop; remapping and additional windows stay put', async () => {
    const f = await behaviorsFixture(2);
    const behavior = new f.FilesWorkspaceBehavior();
    behavior.enable();
    assert.equal(f.actors.length, 0, 'enabling must not launch Files');
    const files = new f.Window('Home', false, false);
    files.get_gtk_application_id = () => 'org.gnome.Nautilus';
    f.windowManager.emit('map', {meta_window: files});
    assert.equal(files.workspace, f.workspaces[0]);
    assert.equal(f.manager.active, f.workspaces[0]);
    files.change_workspace(f.workspaces[2]);
    f.manager.active = f.workspaces[2];
    f.windowManager.emit('map', {meta_window: files});
    assert.equal(files.workspace, f.workspaces[2], 'remapping does not undo a manual move');
    const second = new f.Window('Documents', false, false);
    second.get_wm_class = () => 'org.gnome.Nautilus';
    f.windowManager.emit('map', {meta_window: second});
    assert.equal(second.workspace, f.workspaces[2]);
    files.emit('unmanaged');
    second.emit('unmanaged');
    const reopened = new f.Window('Downloads', false, false);
    reopened.get_gtk_application_id = () => 'org.gnome.Nautilus';
    f.windowManager.emit('map', {meta_window: reopened});
    assert.equal(reopened.workspace, f.workspaces[0], 'closing all browsers resets first-window placement');
    behavior.disable();
    assert.equal(reopened.signals.size, 0);
    assert.equal(f.windowManager.signals.size, 1, 'only the desktop close handler remains');
});

test('existing minimized Files windows prevent first-window placement and are never moved', async () => {
    const f = await behaviorsFixture(2);
    const existing = new f.Window('Home', false, false);
    existing.get_gtk_application_id = () => 'org.gnome.Nautilus';
    existing.minimized = true;
    const behavior = new f.FilesWorkspaceBehavior();
    behavior.enable();
    const next = new f.Window('Documents', false, false);
    next.get_gtk_application_id = () => 'org.gnome.Nautilus';
    f.windowManager.emit('map', {meta_window: next});
    assert.equal(existing.workspace, f.workspaces[2]);
    assert.equal(existing.minimized, true);
    assert.equal(next.workspace, f.workspaces[2]);
    behavior.disable();
    assert.equal(existing.signals.size, 0);
    assert.equal(next.signals.size, 0);
});

test('Files placement ignores other apps, dialogs and hidden helper windows', async () => {
    const f = await behaviorsFixture(2);
    const behavior = new f.FilesWorkspaceBehavior();
    behavior.enable();
    const ordinary = new f.Window('Files', false, false);
    const dialog = new f.Window('Properties', false, false);
    dialog.get_gtk_application_id = () => 'org.gnome.Nautilus';
    dialog.transient = ordinary;
    const helper = new f.Window('Copying', false, false);
    helper.get_gtk_application_id = () => 'org.gnome.Nautilus';
    helper.skip_taskbar = true;
    for (const window of [ordinary, dialog, helper]) {
        f.windowManager.emit('map', {meta_window: window});
        assert.equal(window.workspace, f.workspaces[2]);
    }
    assert.equal(behavior._windows.size, 0);
    assert.equal(f.manager.active, f.workspaces[2]);
    behavior.disable();
});

test('first Files window activates Desktop even on an implicitly sticky secondary monitor', async () => {
    const f = await behaviorsFixture(2);
    const behavior = new f.FilesWorkspaceBehavior();
    behavior.enable();
    const files = new f.Window('Home', true, false);
    files.get_gtk_application_id = () => 'org.gnome.Nautilus';
    f.windowManager.emit('map', {meta_window: files});
    assert.equal(f.manager.active, f.workspaces[0]);
    assert.equal(files.get_monitor(), 1, 'preserve GNOME monitor placement');
    behavior.disable();
});

test('Open Files on Deskspace toggles live without moving existing browser windows', async () => {
    const f = await behaviorsFixture(2);
    const controller = new f.WorkspaceBehaviors(f.settings);
    controller.enable();
    f.flush();
    const existing = new f.Window('Home', false, false);
    existing.get_gtk_application_id = () => 'org.gnome.Nautilus';
    f.windowManager.emit('map', {meta_window: existing});
    assert.equal(existing.workspace, f.workspaces[2]);
    f.settings.set_boolean('open-files-on-desktop', true);
    f.windowManager.emit('map', {meta_window: existing});
    assert.equal(existing.workspace, f.workspaces[2]);
    existing.emit('unmanaged');
    const files = new f.Window('Home', false, false);
    files.get_gtk_application_id = () => 'org.gnome.Nautilus';
    f.windowManager.emit('map', {meta_window: files});
    assert.equal(files.workspace, f.workspaces[0]);
    f.settings.set_boolean('open-files-on-desktop', false);
    f.manager.active = f.workspaces[2];
    const other = new f.Window('Home', false, false);
    other.get_gtk_application_id = () => 'org.gnome.Nautilus';
    f.windowManager.emit('map', {meta_window: other});
    assert.equal(other.workspace, f.workspaces[2]);
    controller.disable();
    assert.equal(f.windowManager.signals.size, 1, 'only the desktop close handler remains');
});

test('Keep Files on its workspace toggles live without undoing existing placements', async () => {
    const f = await behaviorsFixture();
    f.add(new f.Window());
    const files = new f.Window('Home', false, false);
    files.get_gtk_application_id = () => 'org.gnome.Nautilus';
    const behavior = new f.MaximizeWorkspaceBehavior(f.settings);
    behavior.enable();
    f.flush();
    const original = files.workspace;
    behavior.placeOnWorkspace(files);
    assert.equal(files.workspace, original);
    f.settings.set_boolean('keep-files-on-workspace', false);
    behavior.placeOnWorkspace(files);
    assert.equal(files.workspace.index(), 1);
    f.settings.set_boolean('keep-files-on-workspace', true);
    const current = files.workspace;
    behavior.backto(files);
    assert.equal(files.workspace, current);
    assert.equal(Object.keys(behavior._windowidsMaximized).length, 0);
    behavior.disable();
});

test('Files grouping leaves the dock alone while fade remains configurable', async () => {
    const f = await behaviorsFixture();
    const controller = new f.WorkspaceBehaviors(f.settings);
    controller.enable();
    const running = key => controller._components.find(component => component.key === key).running;
    assert.equal(controller._components.some(component => component.key === 'hide-desktop-from-dock'), false);
    assert.equal(running('desktop-fade-in'), false);
    f.settings.set_boolean('desktop-fade-in', true);
    assert.equal(running('desktop-fade-in'), true);
    f.settings.set_boolean('desktop-fade-in', true);
    assert.equal(running('desktop-fade-in'), true);
    f.settings.set_boolean('desktop-fade-in', false);
    assert.equal(running('desktop-fade-in'), false);
    assert.equal(running('maximize-windows-to-workspace'), true);
    controller.disable();
    assert.ok(controller._components.every(component => !component.running));
    assert.equal(f.settings.signals.size, 0);
});

test('only fade preparation starts early; workspace policies wait for Shell readiness', async () => {
    const f = await behaviorsFixture();
    f.Main.layoutManager._startingUp = true;
    f.settings.set_boolean('desktop-fade-in', true);
    const controller = new f.WorkspaceBehaviors(f.settings);
    controller.enable();
    assert.deepEqual(Array.from(controller._components.filter(component => component.running), component => component.key), ['desktop-fade-in']);
    f.Main.layoutManager._startingUp = false;
    f.Main.layoutManager.emit('startup-complete');
    assert.equal(controller._components.find(component => component.key === 'maximize-windows-to-workspace').running, true);
    assert.equal(f.Main.layoutManager.signals.size, 0);
    controller.disable();
    f.Main.layoutManager._startingUp = true;
    controller.enable();
    controller.disable();
    f.Main.layoutManager._startingUp = false;
    f.Main.layoutManager.emit('startup-complete');
    assert.ok(controller._components.every(component => !component.running));
    assert.equal(f.Main.layoutManager.signals.size, 0);
});

test('workspace behavior preferences toggle independently and clean up on disable/re-enable', async () => {
    const f = await behaviorsFixture();
    const controller = new f.WorkspaceBehaviors(f.settings);
    controller.enable();
    assert.equal(f.windowManager.signals.size, 7, 'six optional handlers plus the desktop close handler');
    assert.equal(f.Main.overview.signals.size, 1);
    f.settings.set_boolean('maximize-windows-to-workspace', false);
    assert.equal(f.windowManager.signals.size, 1, 'only the desktop close handler remains');
    assert.equal(f.Main.overview.signals.size, 0);
    f.switchTo(1);
    f.flush();
    assert.equal(f.Main.overview.shown, 1);
    f.settings.set_boolean('overview-on-empty-workspace', false);
    f.Main.overview.visible = false;
    f.switchTo(2);
    f.flush();
    assert.equal(f.Main.overview.shown, 1);
    f.settings.set_boolean('maximize-windows-to-workspace', true);
    assert.equal(f.windowManager.signals.size, 7, 'six optional handlers plus the desktop close handler');
    controller.disable();
    assert.equal(f.windowManager.signals.size, 1, 'only the desktop close handler remains');
    assert.equal(f.Main.extensionManager.signals.size, 0);
    assert.equal(f.settings.signals.size, 0);
    assert.equal(f.timers.size, 0);
    controller.enable();
    assert.equal(f.windowManager.signals.size, 7, 'six optional handlers plus the desktop close handler');
    controller.disable();
});

test('active standalone extensions prevent duplicate handling and hand off when disabled', async () => {
    const f = await behaviorsFixture();
    const controller = new f.WorkspaceBehaviors(f.settings);
    const uuids = ['MaximizeWindowIntoNewWorkspace@kyleross.com', 'overview-on-empty-workspace@fthx'];
    for (const uuid of uuids)
        f.Main.extensionManager.extensions.set(uuid, {uuid, state: 1});
    controller.enable();
    assert.equal(f.windowManager.signals.size, 1, 'only the desktop close handler remains');
    assert.equal(f.timers.size, 0);
    for (const uuid of uuids) {
        const extension = {uuid, state: 2};
        f.Main.extensionManager.extensions.set(uuid, extension);
        f.Main.extensionManager.emit('extension-state-changed', extension);
    }
    assert.equal(f.windowManager.signals.size, 7, 'six optional handlers plus the desktop close handler');
    const activating = {uuid: uuids[0], state: 8};
    f.Main.extensionManager.extensions.set(activating.uuid, activating);
    f.Main.extensionManager.emit('extension-state-changed', activating);
    assert.equal(f.windowManager.signals.size, 1, 'only the desktop close handler remains');
    assert.equal(controller._components[1].running, true);
    controller.disable();
    assert.equal(f.timers.size, 0);
});

test('hidden Files helper does not occupy workspaces for Overview or app separation', async () => {
    const f = await behaviorsFixture(0);
    f.add(new f.Window());
    const helper = new f.Window('Metadata', false, false);
    helper.requestedSticky = true;
    helper._deskspaceMetadataHelper = true;
    helper.skip_taskbar = true;
    helper.get_gtk_application_id = () => 'org.gnome.Nautilus';
    assert.equal(helper.is_always_on_all_workspaces(), false, 'user-sticky is not always-sticky');
    const maximize = new f.MaximizeWorkspaceBehavior(f.settings);
    assert.equal(maximize.getFirstFreeMonitor(f.manager, 0), 1);
    assert.equal(maximize.getLastOcupiedMonitor(f.manager, 2, 0), 0);
    const overview = new f.EmptyWorkspaceOverviewBehavior();
    overview.enable();
    f.switchTo(1);
    f.flush();
    assert.equal(f.Main.overview.visible, true);
    overview.disable();
});

test('empty workspace overview is deferred, coalesced, and never shown over occupied Desktop', async () => {
    const f = await behaviorsFixture();
    f.add(new f.Window());
    f.flush();
    const behavior = new f.EmptyWorkspaceOverviewBehavior();
    behavior.enable();
    f.display.emit('window-left-monitor');
    f.flush();
    assert.equal(f.Main.overview.shown, 0);
    f.switchTo(1);
    f.display.emit('window-left-monitor');
    f.display.emit('window-left-monitor');
    assert.equal(f.Main.overview.shown, 0);
    assert.equal(f.timers.size, 1);
    f.flush();
    assert.equal(f.Main.overview.shown, 1);
    f.Main.overview.visible = false;
    f.switchTo(2);
    behavior.disable();
    f.flush();
    assert.equal(f.Main.overview.shown, 1, 'turning off cancels pending Overview');
});

test('empty workspace overview waits for a stage grab and rechecks the final workspace', async () => {
    const f = await behaviorsFixture(0);
    f.add(new f.Window());
    f.flush();
    const behavior = new f.EmptyWorkspaceOverviewBehavior();
    behavior.enable();
    f.stage.is_grabbed = true;
    f.switchTo(1);
    f.flush();
    assert.equal(f.Main.overview.shown, 0);
    assert.equal(f.stage.signals.size, 1);
    f.switchTo(0);
    f.stage.is_grabbed = false;
    f.stage.emit('notify::is-grabbed');
    f.flush();
    assert.equal(f.Main.overview.shown, 0);
    assert.equal(f.stage.signals.size, 0);
    f.stage.is_grabbed = true;
    f.switchTo(1);
    f.flush();
    f.stage.is_grabbed = false;
    f.stage.emit('notify::is-grabbed');
    f.flush();
    assert.equal(f.Main.overview.shown, 1);
    assert.equal(f.stage.signals.size, 0);
    f.Main.overview.visible = false;
    f.stage.emit('notify::is-grabbed');
    f.flush();
    assert.equal(f.Main.overview.shown, 1, 'dismissing Overview must not reopen it');
    behavior.disable();
});

test('disabling empty workspace overview cancels a deferred stage-grab listener', async () => {
    const f = await behaviorsFixture(1);
    const behavior = new f.EmptyWorkspaceOverviewBehavior();
    behavior.enable();
    f.stage.is_grabbed = true;
    f.display.emit('window-left-monitor');
    f.flush();
    assert.equal(f.stage.signals.size, 1);
    behavior.disable();
    assert.equal(f.stage.signals.size, 0);
    f.stage.is_grabbed = false;
    f.stage.emit('notify::is-grabbed');
    f.flush();
    assert.equal(f.Main.overview.shown, 0);
});

test('Files stays put through maximization, fullscreen, restore, startup and unminimize', async () => {
    for (const index of [0, 1]) {
        for (const identity of ['get_gtk_application_id', 'get_wm_class']) {
            const f = await behaviorsFixture(index);
            f.add(new f.Window());
            const files = new f.Window('A folder', false, false);
            files[identity] = () => 'org.gnome.Nautilus';
            const original = files.workspace;
            const behavior = new f.MaximizeWorkspaceBehavior();
            behavior.enable();
            files.maximized = 3;
            f.windowManager.emit('map', {meta_window: files});
            assert.equal(Object.keys(behavior._windowidsPendingStartup).length, 0);
            f.flush();
            f.windowManager.emit('map', {meta_window: files});
            f.windowManager.emit('unminimize', {meta_window: files});
            for (const change of Object.values(f.Meta.SizeChange)) {
                f.windowManager.emit('size-change', {meta_window: files}, change, {});
                f.windowManager.emit('size-changed', {meta_window: files});
            }
            behavior.placeOnWorkspace(files);
            assert.equal(f.timers.size, 0);
            assert.equal(files.workspace, original);
            assert.equal(f.manager.reorders, 0);
            assert.equal(Object.keys(behavior._windowidsMaximized).length, 0);
            behavior.disable();
        }
    }
});

test('other applications separate and restore without moving Files or its workspace', async () => {
    for (const [primaryOnly, activeIndex] of [[true, 0], [false, 0], [true, 1], [false, 1]]) {
        const f = await behaviorsFixture(activeIndex, primaryOnly);
        const desktop = f.add(new f.Window());
        const files = new f.Window('Files', false, false);
        files.get_gtk_application_id = () => 'org.gnome.Nautilus';
        const original = files.workspace;
        const application = new f.Window('Editor', false, false);
        const behavior = new f.MaximizeWorkspaceBehavior();
        behavior.enable();
        f.flush();
        behavior.placeOnWorkspace(application);
        assert.notEqual(application.workspace, original);
        assert.equal(f.manager.active, application.workspace);
        assert.equal(files.workspace, original);
        assert.equal(desktop.workspace.index(), 0);
        assert.equal(original.index(), activeIndex);
        behavior.backto(application);
        assert.equal(application.workspace, original);
        assert.equal(f.manager.active, original);
        assert.equal(files.workspace, original);
        assert.equal(f.manager.reorders, 0);
        behavior.disable();
    }
});

test('regrouping an application leaves Files opened after separation on its workspace', async () => {
    for (const primaryOnly of [true, false]) {
        const f = await behaviorsFixture(0, primaryOnly);
        const desktop = f.add(new f.Window());
        const application = new f.Window('Editor', false, false);
        const behavior = new f.MaximizeWorkspaceBehavior();
        behavior.enable();
        f.flush();
        behavior.placeOnWorkspace(application);
        const reorders = f.manager.reorders;
        const files = new f.Window('Files', false, false);
        files.get_gtk_application_id = () => 'org.gnome.Nautilus';
        files.workspace = desktop.workspace;
        const original = files.workspace;
        behavior.backto(application);
        assert.equal(files.workspace, original);
        assert.equal(application.workspace, original);
        assert.equal(f.manager.reorders, reorders);
        behavior.disable();
    }
});

test('directly separated windows stay minimized and are not moved after destruction', async () => {
    const f = await behaviorsFixture();
    f.add(new f.Window());
    const files = new f.Window('Files', false, false);
    files.get_gtk_application_id = () => 'org.gnome.Nautilus';
    const application = new f.Window('Editor', false, false);
    const behavior = new f.MaximizeWorkspaceBehavior();
    behavior.enable();
    f.flush();
    behavior.placeOnWorkspace(application);
    application.focused = false;
    application.minimized = true;
    f.windowManager.emit('minimize', {meta_window: application});
    assert.equal(application.minimized, true);
    assert.equal(application.focused, false);
    application.minimized = false;
    behavior.placeOnWorkspace(application);
    application.change_workspace_by_index = () => assert.fail('cannot move a destroyed window');
    f.windowManager.emit('destroy', {meta_window: application});
    assert.equal(Object.keys(behavior._windowidsMaximized).length, 0);
    behavior.disable();
});

test('closing a maximized app never reorders Deskspace ahead of surviving apps', async () => {
    const f = await behaviorsFixture(1);
    const desktop = f.add(new f.Window());
    const closing = new f.Window('Editor', false, false);
    const remaining = new f.Window('Terminal', false, false);
    remaining.workspace = f.workspaces[2];
    const behavior = new f.MaximizeWorkspaceBehavior();
    behavior.enable();
    f.flush();
    behavior._windowidsMaximized[closing.get_id()] = 'reorder';
    f.windowManager.emit('destroy', {meta_window: closing});
    assert.equal(f.manager.reorders, 0);
    assert.equal(desktop.workspace, f.workspaces[0]);
    assert.equal(remaining.workspace, f.workspaces[2]);
    assert.equal(Object.keys(behavior._windowidsMaximized).length, 0);
    behavior.disable();
    f.emulator.disable();
});

test('fullscreen application separates from Desktop and regroups on restore', async () => {
    const f = await behaviorsFixture();
    const desktop = f.add(new f.Window());
    const application = new f.Window('Files', false, false);
    const behavior = new f.MaximizeWorkspaceBehavior();
    behavior.enable();
    f.flush();
    application.fullscreen = true;
    f.windowManager.emit('size-change', {meta_window: application}, f.Meta.SizeChange.FULLSCREEN, {});
    f.windowManager.emit('size-changed', {meta_window: application});
    assert.equal(application.workspace.index(), 1);
    assert.equal(desktop.workspace.index(), 0);
    application.fullscreen = false;
    f.windowManager.emit('size-change', {meta_window: application}, f.Meta.SizeChange.UNFULLSCREEN, {});
    f.windowManager.emit('size-changed', {meta_window: application});
    assert.equal(desktop.workspace.index(), 0);
    assert.equal(application.workspace, desktop.workspace);
    behavior.disable();
});

test('maximized startup windows wait for startup and Overview dismissal', async () => {
    const f = await behaviorsFixture();
    f.add(new f.Window());
    const application = new f.Window('Files', false, false);
    application.maximized = 3;
    const behavior = new f.MaximizeWorkspaceBehavior();
    f.Main.overview.visible = true;
    behavior.enable();
    f.windowManager.emit('map', {meta_window: application});
    assert.equal(f.manager.reorders, 0);
    f.flush();
    assert.equal(f.manager.reorders, 0);
    f.Main.overview.visible = false;
    f.Main.overview.emit('hidden');
    assert.equal(application.workspace.index(), 1);
    behavior.disable();
});

test('normal windows, transients, and Desktop never trigger workspace separation', async () => {
    const f = await behaviorsFixture();
    const desktop = f.add(new f.Window());
    const application = new f.Window('Files', false, false);
    const behavior = new f.MaximizeWorkspaceBehavior();
    behavior.enable();
    f.flush();
    f.windowManager.emit('map', {meta_window: application});
    desktop.maximized = 3;
    f.windowManager.emit('map', {meta_window: desktop});
    f.windowManager.emit('size-change', {meta_window: desktop}, f.Meta.SizeChange.FULLSCREEN, {});
    f.windowManager.emit('size-changed', {meta_window: desktop});
    application.maximized = 3;
    application.transient = desktop;
    f.windowManager.emit('map', {meta_window: application});
    f.flush();
    assert.equal(f.manager.reorders, 0);
    behavior.disable();
});

test('destroy and toggle off cancel delayed moves and clear remembered windows', async () => {
    const f = await behaviorsFixture();
    f.add(new f.Window());
    const application = new f.Window('Files', false, false);
    application.maximized = 3;
    const behavior = new f.MaximizeWorkspaceBehavior();
    behavior.enable();
    f.flush();
    f.windowManager.emit('map', {meta_window: application});
    assert.equal(f.timers.size, 1);
    f.windowManager.emit('destroy', {meta_window: application});
    f.flush();
    assert.equal(f.manager.reorders, 0);
    f.windowManager.emit('map', {meta_window: application});
    behavior.disable();
    f.flush();
    assert.equal(f.manager.reorders, 0);
    assert.equal(Object.keys(behavior._windowidsPendingStability).length, 0);
    assert.equal(Object.keys(behavior._windowidsMaximized).length, 0);
});

async function bellFixture() {
    const f = await fixture();
    const played = [];
    const player = {play_from_theme: (...args) => played.push(args)};
    f.display.get_sound_player = () => player;
    f.Main.messageTray = new Signals();
    const controls = {audible: true};
    const {WindowAttentionBell} = await f.load('windowAttentionBell.js', {
        'gi://Gio': {default: {
            Cancellable: class { cancel() { this.cancelled = true; } },
            Settings: class { get_boolean() { return controls.audible; } },
        }},
        'gi://Meta': {default: {Window: f.Window}},
        'resource:///org/gnome/shell/ui/main.js': f.Main,
        'resource:///org/gnome/shell/ui/messageTray.js': {Urgency: {LOW: 0, NORMAL: 1, CRITICAL: 3}},
    });
    class WindowAttentionSource extends Signals {
        constructor(window) {
            super();
            this._window = window;
            this.policy = {enableSound: true};
            this.notifications = [];
            this.banners = 0;
        }
        addNotification(notification) {
            this.notifications.push(notification);
            this.emit('notification-added', notification);
            // This models GNOME 51's notification-request-banner ordering.
            if (notification.urgency !== 0) this.banners++;
        }
    }
    const behavior = new WindowAttentionBell();
    return {...f, behavior, played, player, controls, WindowAttentionSource,
        notify(window, {urgency = 1, sound = true} = {}) {
            const source = new WindowAttentionSource(window);
            source.policy.enableSound = sound;
            const notification = Object.assign(new Signals(), {source, urgency, acknowledged: false});
            notification.connect('activated', () => {
                window.focused = true;
                window.emit('focus');
            });
            f.Main.messageTray.emit('source-added', source);
            source.addNotification(notification);
            return {source, notification};
        },
    };
}

test('attention bell suppresses only the banner and retains unread notification and activation', async () => {
    const f = await bellFixture();
    const window = new f.Window('Files', false, false);
    window.demands_attention = true;
    const shellOwner = {};
    let shellRequests = 0;
    f.display.connectObject('window-demands-attention', () => shellRequests++, shellOwner);
    f.behavior.enable();
    const {source, notification} = f.notify(window);
    assert.equal(source.banners, 0);
    assert.equal(source.notifications[0], notification);
    assert.equal(notification.acknowledged, false);
    assert.equal(f.played.length, 1);
    assert.equal(f.played[0][0], 'bell-window-system');
    assert.equal(window.has_focus(), false, 'attention must never steal focus');
    f.display.emit('window-demands-attention', window);
    assert.equal(shellRequests, 1, 'Shell handlers remain connected');
    notification.emit('activated');
    assert.equal(window.has_focus(), true, 'explicit notification activation remains available');
    f.behavior.disable();
    f.display.emit('window-demands-attention', window);
    assert.equal(shellRequests, 2);
});

test('urgent and demands-attention coalesce per window until focus or both flags clear', async () => {
    const f = await bellFixture();
    const window = new f.Window('Files', false, false);
    f.behavior.enable();
    window.demands_attention = true;
    f.notify(window);
    window.urgent = true;
    f.notify(window);
    assert.equal(f.played.length, 1);
    window.demands_attention = false;
    window.emit('notify::demands-attention');
    f.notify(window);
    assert.equal(f.played.length, 1, 'remaining urgency is the same attention episode');
    window.urgent = false;
    window.emit('notify::urgent');
    window.urgent = true;
    f.notify(window);
    assert.equal(f.played.length, 2);
    const other = new f.Window('Terminal', false, false);
    other.urgent = true;
    f.notify(other);
    assert.equal(f.played.length, 3, 'different windows get independent bells');
    f.behavior.disable();
});

test('ordinary notifications and critical attention alerts remain unchanged', async () => {
    const f = await bellFixture();
    f.behavior.enable();
    const window = new f.Window('Files', false, false);
    const ordinary = new Signals();
    ordinary._window = window;
    f.Main.messageTray.emit('source-added', ordinary);
    const notification = {source: ordinary, urgency: 1};
    ordinary.emit('notification-added', notification);
    assert.equal(notification.urgency, 1);
    const critical = f.notify(window, {urgency: 3});
    assert.equal(critical.notification.urgency, 3);
    assert.equal(critical.source.banners, 1);
    assert.equal(f.played.length, 0);
    f.behavior.disable();
});

test('muted bell and application sound preserve banners without consuming an attention episode', async () => {
    const f = await bellFixture();
    f.behavior.enable();
    f.controls.audible = false;
    const window = new f.Window('Files', false, false);
    const muted = f.notify(window);
    assert.equal(muted.source.banners, 1);
    assert.equal(muted.notification.urgency, 1);
    assert.equal(muted.source.notifications[0], muted.notification);
    assert.equal(muted.notification.acknowledged, false);
    f.controls.audible = true;
    const silentApp = f.notify(new f.Window('Chat', false, false), {sound: false});
    assert.equal(silentApp.source.banners, 1);
    assert.equal(silentApp.notification.urgency, 1);
    assert.equal(silentApp.notification.acknowledged, false);
    assert.equal(f.played.length, 0);
    assert.equal(f.behavior._windows.size, 0);
    assert.equal(f.notify(window).source.banners, 0);
    assert.equal(f.played.length, 1, 'unmuting permits a bell for the same window');
    f.controls.audible = false;
    assert.equal(f.notify(window).source.banners, 1, 'muting an existing episode preserves banners');
    f.behavior.disable();
});

test('focused and skipped windows do not ring the attention bell', async () => {
    const f = await bellFixture();
    f.behavior.enable();
    const focused = new f.Window('Files', false, false);
    focused.focused = true;
    f.notify(focused);
    const skipped = new f.Window('Panel', false, false);
    skipped.skip_taskbar = true;
    f.notify(skipped);
    assert.equal(f.played.length, 0);
    f.behavior.disable();
});

test('sound request failure falls back to the original banner', async () => {
    const f = await bellFixture();
    f.player.play_from_theme = () => { throw new Error('Test sound failure'); };
    f.behavior.enable();
    const window = new f.Window('Files', false, false);
    const {source, notification} = f.notify(window);
    assert.equal(source.banners, 1);
    assert.equal(notification.urgency, 1);
    assert.equal(source.notifications[0], notification);
    assert.equal(f.behavior._windows.size, 0);
    assert.equal(f.notify(window).source.banners, 1, 'a failed bell must not suppress later banners');
    f.behavior.disable();
});

test('bell disable cleans up only its handlers and restores normal future banners', async () => {
    const f = await bellFixture();
    const window = new f.Window('Files', false, false);
    f.behavior.enable();
    const {source, notification} = f.notify(window);
    const cancellable = f.played[0][2];
    source.emit('destroy');
    assert.equal(source.signals.size, 0);
    window.emit('unmanaged');
    assert.equal(window.signals.size, 0);
    f.behavior.disable();
    assert.equal(cancellable.cancelled, true);
    assert.equal(f.Main.messageTray.signals.size, 0);
    assert.equal(f.behavior._sources.size, 0);
    assert.equal(f.behavior._windows.size, 0);
    assert.equal(source.notifications[0], notification, 'retained entries are not removed by the bell component');
    const normal = f.notify(new f.Window('Files', false, false));
    assert.equal(normal.source.banners, 1);
    f.behavior.enable();
    f.notify(new f.Window('Files', false, false));
    assert.equal(f.played.length, 2);
    f.behavior.disable();
});

test('unrecognised attention-source contract leaves GNOME banners intact', async () => {
    const f = await bellFixture();
    f.behavior.enable();
    const source = new f.WindowAttentionSource({});
    f.Main.messageTray.emit('source-added', source);
    const notification = {source, urgency: 1};
    source.addNotification(notification);
    assert.equal(source.banners, 1);
    assert.equal(notification.urgency, 1);
    assert.equal(f.played.length, 0);
    f.behavior.disable();
});

test('system-bell preference toggles immediately and waits for the standalone remover', async () => {
    const f = await bellFixture();
    const {WorkspaceBehaviors} = await f.load('workspaceBehaviors.js', {
        'gi://GLib': {default: f.GLib},
        'resource:///org/gnome/shell/ui/main.js': f.Main,
        'resource:///org/gnome/shell/misc/extensionUtils.js': {ExtensionState: {ACTIVE: 1, ACTIVATING: 8}},
        './maximizeWorkspace.js': {MaximizeWorkspaceBehavior: class {}},
        './windowAttentionBell.js': {WindowAttentionBell: f.behavior.constructor},
        './desktopDock.js': {DesktopDock: class { enable() {} disable() {} }},
        './desktopFade.js': {DesktopFade: class { enable() {} disable() {} }},
    });
    const settings = Object.assign(new Signals(), {
        on: true,
        get_boolean(key) { return key === 'window-attention-system-bell' && this.on; },
        get_double() { return 0; },
        set(value) { this.on = value; this.emit('changed::window-attention-system-bell'); },
    });
    const controller = new WorkspaceBehaviors(settings);
    controller.enable();
    assert.equal(f.notify(new f.Window('Files', false, false)).source.banners, 0);
    settings.set(false);
    assert.equal(f.notify(new f.Window('Files', false, false)).source.banners, 1);
    const uuid = 'windowIsReady_Remover@nunofarruca@gmail.com';
    f.Main.extensionManager.extensions.set(uuid, {uuid, state: 1});
    settings.set(true);
    assert.equal(f.Main.messageTray.signals.size, 0);
    f.Main.extensionManager.extensions.set(uuid, {uuid, state: 2});
    f.Main.extensionManager.emit('extension-state-changed', {uuid, state: 2});
    assert.equal(f.notify(new f.Window('Files', false, false)).source.banners, 0);
    assert.equal(f.played.length, 2);
    controller.disable();
    assert.equal(f.Main.messageTray.signals.size, 0);
    assert.equal(settings.signals.size, 0);
});

async function startupFixture(on) {
    const f = await fixture(1);
    let discover = async () => ({argv: ['desktop']});
    let register = async () => {};
    const notifications = [];
    f.Main.notifyError = (...args) => notifications.push(args);
    let activations = 0;
    f.workspaces[0].activate = () => { activations++; f.manager.active = f.workspaces[0]; };
    f.Main.overview.hide = () => { f.Main.overview.visible = false; };
    f.Main.activateWindow = (window, _time, workspaceIndex) => {
        activations++;
        f.manager.active = f.workspaces[workspaceIndex];
        f.display.focus_window = window;
        f.Main.overview.hide();
    };
    const {default: Extension, waitForDesktopIdentity} = await f.load('extension.js', {
        'gi://GLib': {default: f.GLib},
        'gi://Gio': {default: {Cancellable}},
        'gi://GObject': {default: {Object: Signals, signal_handler_disconnect: (token, id) => token.disconnect(id)}},
        'gi://Shell': {default: {AppSystem: {get_default: () => ({lookup_app: () => ({})})}}},
        'resource:///org/gnome/shell/extensions/extension.js': {Extension: class {}},
        'resource:///org/gnome/shell/ui/main.js': f.Main,
        './emulateX11WindowType.js': {EmulateX11WindowType: class {}},
        './visibleArea.js': {VisibleArea: class {}},
        './workspaceBehaviors.js': {WorkspaceBehaviors: class {}, FilesWorkspaceBehavior: class {}},
        './overviewStyle.js': {OverviewStyle: class {}},
        './desktopApplication.js': {findDesktopApplication: (_path, token) => discover(token),
            registerDesktopApplication: (_path, token) => register(token)},
        './desktopDock.js': {DesktopDock: class {}},
    }, '\nexport {waitForDesktopIdentity};');
    const extension = new Extension({});
    extension.data.launchCancellable = new Cancellable();
    extension.data.startupViewPending = true;
    extension.data.settings = {get_boolean: key => {
        assert.equal(key, 'start-on-desktop'); return on;
    }};
    return {...f, extension, waitForDesktopIdentity, notifications, setDiscovery(fn) { discover = fn; }, setRegistration(fn) { register = fn; }, activations: () => activations};
}

test('desktop launch waits for application discovery to finish', async () => {
    const {extension, setDiscovery} = await startupFixture(true);
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    setDiscovery(() => pending);
    let launches = 0;
    extension._launchDesktopProcess = () => launches++;
    extension.launchDesktop();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(launches, 0);
    finish();
    await pending;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(launches, 1);
});

test('registration failures report once without spawning or scheduling a restart', async () => {
    const f = await startupFixture(true);
    let launches = 0;
    f.extension._launchDesktopProcess = () => launches++;
    f.setRegistration(async () => { throw new Error('Cannot register Deskspace identity'); });
    f.extension.launchDesktop();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(launches, 0);
    assert.equal(f.notifications.length, 1);
    assert.match(f.notifications[0][1], /Cannot register/);
    assert.equal(f.timers.size, 0);
    f.setRegistration(async () => {});
    f.extension.launchDesktop();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(launches, 1, 'a later attempt can recover from failed registration');
    assert.equal(f.notifications.length, 1);
});

test('disable during identity registration prevents a late launch', async () => {
    const f = await startupFixture(true);
    let finish;
    f.setRegistration(() => new Promise(resolve => { finish = resolve; }));
    let launches = 0;
    f.extension._launchDesktopProcess = () => launches++;
    f.extension.launchDesktop();
    await new Promise(resolve => setImmediate(resolve));
    f.extension.data.launchCancellable.cancel();
    finish();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(launches, 0);
    assert.equal(f.notifications.length, 0);
});

test('disable while application discovery is pending prevents a late desktop launch', async () => {
    const {extension, setDiscovery} = await startupFixture(true);
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    setDiscovery(() => pending);
    const cancellable = extension.data.launchCancellable;
    extension.data.x11Manager = {disable() {}};
    extension.data.visibleArea = {disable() {}};
    extension.killCurrentProcess = () => {};
    let launches = 0;
    extension._launchDesktopProcess = () => launches++;
    extension.launchDesktop();
    extension.disable();
    assert.equal(cancellable.is_cancelled(), true);
    finish();
    await pending;
    assert.equal(launches, 0);
});

test('Start on Deskspace activates workspace 1 and leaves Overview once after Desktop maps', async () => {
    const f = await startupFixture(true);
    f.Main.overview.visible = true;
    f.extension._applyStartupView(new f.Window('Files', false, false));
    assert.equal(f.activations(), 0);
    const desktop = f.add(new f.Window());
    f.extension._applyStartupView(desktop);
    assert.equal(f.activations(), 1);
    assert.equal(f.Main.overview.visible, false);
    assert.equal(f.display.focus_window, desktop);
    f.extension._applyStartupView(desktop);
    assert.equal(f.activations(), 1, 'relaunch and later maps do not reset the user view');
});

test('Start on Deskspace transfers keyboard focus from another startup application', async () => {
    const f = await startupFixture(true);
    const other = new f.Window('Autostart app', false, false);
    f.display.focus_window = other;
    const desktop = f.add(new f.Window());
    f.extension._applyStartupView(desktop);
    assert.equal(f.display.focus_window, desktop);
    assert.equal(f.activations(), 1);
    f.display.focus_window = other;
    f.extension._applyStartupView(desktop);
    assert.equal(f.display.focus_window, other, 'later focus choices are left alone');
});

test('Start on Deskspace off opens Overview without moving applications or workspaces', async () => {
    const f = await startupFixture(false);
    const workspace = f.manager.active;
    const desktop = f.add(new f.Window());
    f.extension._applyStartupView(desktop);
    assert.equal(f.Main.overview.visible, true);
    assert.equal(f.activations(), 0);
    assert.equal(f.manager.active, workspace);
    assert.equal(f.extension.data.startupViewPending, false);
});

test('mapping Desktop during Shell startup defers the startup view choice', async () => {
    for (const startOnDesktop of [true, false]) {
        const f = await startupFixture(startOnDesktop);
        const desktop = f.add(new f.Window());
        f.Main.layoutManager._startingUp = true;
        f.extension._applyStartupView(desktop);
        assert.equal(f.extension.data.startupViewPending, true);
        assert.equal(f.activations(), 0);
        assert.equal(f.Main.overview.visible, false);
        f.Main.layoutManager._startingUp = false;
        f.extension._applyStartupView(desktop);
        assert.equal(f.extension.data.startupViewPending, false);
        assert.equal(f.activations(), startOnDesktop ? 1 : 0);
        assert.equal(f.Main.overview.visible, !startOnDesktop);
    }
});

async function fadeFixture(waitForOverview = () => false) {
    const f = await fixture();
    const skipped = [];
    f.Main.wm.skipNextEffect = actor => skipped.push(actor);
    const {DesktopFade} = await f.load('desktopFade.js', {
        'gi://Clutter': {default: {AnimationMode: {EASE_OUT_QUAD: 1}}},
        'resource:///org/gnome/shell/ui/main.js': f.Main,
    });
    const fade = new DesktopFade(waitForOverview);
    const actor = (title = 'Deskspace', owned = true) => {
        const window = new f.Window(title, false, owned);
        const item = Object.assign(new Signals(), {
            meta_window: window, opacity: 255, scale_x: 1, scale_y: 1,
            get_meta_window: () => window,
            ease(params) { this.animation = params; },
            remove_transition(name) {
                assert.equal(name, 'opacity');
                this.animation?.onStopped();
                this.animation = null;
            },
        });
        f.actors[f.actors.length - 1] = item;
        f.add(window);
        return item;
    };
    return {...f, fade, actor, skipped};
}

test('desktop fade waits for the GTK title to identify the authenticated desktop window', async () => {
    const f = await fadeFixture();
    f.fade.enable();
    const actor = f.actor('');
    f.windowGroup.emit('child-added', actor);
    assert.equal(f.skipped.length, 0);
    actor.meta_window.title = 'Deskspace';
    actor.meta_window.emit('notify::title');
    assert.equal(f.skipped.length, 1);
    f.windowManager.emit('map', actor);
    assert.equal(actor.animation.opacity, 255);
    f.fade.disable();
    assert.equal(f.fade._windows.size, 0);
});

test('login fade starts after Overview closes, including secondary desktop surfaces', async () => {
    let pending = true;
    const f = await fadeFixture(() => pending);
    f.Main.overview.visible = true;
    f.fade.enable();
    const primary = f.actor();
    f.windowManager.emit('map', primary);
    pending = false;
    const secondary = f.actor('Deskspace Monitor 2');
    f.windowManager.emit('map', secondary);
    for (const actor of [primary, secondary]) {
        assert.equal(actor.opacity, 0);
        assert.equal(actor.animation, undefined, 'do not fade underneath the Overview exit animation');
    }
    f.Main.overview.visible = false;
    f.Main.overview.emit('hidden');
    for (const actor of [primary, secondary])
        assert.equal(actor.animation.opacity, 255);
    f.fade.disable();
    assert.equal(primary.opacity, 255);
    assert.equal(secondary.opacity, 255);
});

test('an early desktop stays transparent until startup and Overview hiding finish', async () => {
    let pending = true;
    const f = await fadeFixture(() => pending);
    f.Main.layoutManager._startingUp = true;
    f.fade.enable();
    const actor = f.actor();
    f.windowManager.emit('map', actor);
    f.Main.overview.emit('hidden');
    assert.equal(actor.opacity, 0);
    assert.equal(actor.animation, undefined);
    pending = false;
    f.Main.overview.visible = true;
    f.Main.layoutManager._startingUp = false;
    f.Main.layoutManager.emit('startup-complete');
    assert.equal(actor.animation, undefined, 'wait through the Overview exit animation');
    f.Main.overview.visible = false;
    f.Main.overview.emit('hidden');
    assert.equal(actor.animation.opacity, 255);
    f.fade.disable();
    assert.equal(f.Main.layoutManager.signals.size, 0);
});

test('an early fade starts at Shell readiness when Overview is already hidden or requested', async () => {
    for (const startOnDesktop of [true, false]) {
        const f = await fadeFixture(() => startOnDesktop);
        f.Main.layoutManager._startingUp = true;
        f.fade.enable();
        const actor = f.actor();
        f.windowManager.emit('map', actor);
        assert.equal(actor.animation, undefined);
        f.Main.layoutManager._startingUp = false;
        f.Main.overview.visible = !startOnDesktop;
        f.Main.layoutManager.emit('startup-complete');
        assert.equal(actor.animation.opacity, 255);
        f.fade.disable();
    }
});

test('disable cancels a cold-start fade before Shell completes startup', async () => {
    const f = await fadeFixture(() => true);
    f.Main.layoutManager._startingUp = true;
    f.fade.enable();
    const actor = f.actor();
    f.windowManager.emit('map', actor);
    f.fade.disable();
    f.Main.layoutManager._startingUp = false;
    f.Main.layoutManager.emit('startup-complete');
    f.Main.overview.emit('hidden');
    assert.equal(actor.animation, undefined);
    assert.equal(actor.opacity, 255);
    assert.equal(f.Main.layoutManager.signals.size, 0);
});

test('starting in Overview does not leave Desktop waiting invisibly for Overview to close', async () => {
    const f = await fadeFixture(() => false);
    f.Main.overview.visible = true;
    f.fade.enable();
    const actor = f.actor();
    f.windowManager.emit('map', actor);
    assert.equal(actor.animation.opacity, 255);
    f.fade.disable();
});

test('disabling a login fade waiting for Overview restores visibility and cleans its listener', async () => {
    const f = await fadeFixture(() => true);
    f.Main.overview.visible = true;
    f.fade.enable();
    const actor = f.actor();
    f.windowManager.emit('map', actor);
    actor.remove_transition = () => assert.fail('the fade has not started');
    f.fade.disable();
    assert.equal(actor.opacity, 255);
    assert.equal(f.Main.overview.signals.size, 0);
});

test('desktop fade skips the normal opening effect before map and animates only opacity', async () => {
    const f = await fadeFixture();
    f.windowManager.connect('map', (_manager, actor) => {
        assert.ok(f.skipped.includes(actor), 'Shell must see the skip before its map handler');
    });
    f.fade.enable();
    const actor = f.actor();
    f.windowGroup.emit('child-added', actor);
    assert.equal(f.skipped.length, 1, 'prepare only once across creation signals');
    assert.equal(actor.opacity, 0, 'Desktop must be transparent before its first map');
    f.windowManager.emit('map', actor);
    assert.equal(actor.opacity, 0);
    assert.equal(actor.animation.opacity, 255);
    assert.equal(actor.animation.duration, 500);
    assert.equal(actor.animation.scale_x, undefined);
    assert.equal(actor.scale_x, 1);
    assert.equal(actor.scale_y, 1);
    actor.opacity = 255;
    actor.animation.onStopped();
    assert.equal(actor.signals.size, 0);
    f.fade.disable();
});

test('disabling desktop fade before map restores the prepared surface', async () => {
    const f = await fadeFixture();
    f.fade.enable();
    const actor = f.actor();
    assert.equal(actor.opacity, 0);
    actor.remove_transition = () => assert.fail('the fade has not started');
    f.fade.disable();
    assert.equal(actor.opacity, 255);
    assert.equal(actor.signals.size, 0);
});

test('desktop fade always uses half a second on every monitor', async () => {
    const f = await fadeFixture();
    f.fade.enable();
    const first = f.actor();
    f.windowManager.emit('map', first);
    assert.equal(first.animation.duration, 500);
    const second = f.actor('Deskspace Monitor 2');
    f.windowManager.emit('map', second);
    assert.equal(second.animation.duration, 500);
    f.fade.disable();
});

test('desktop fade leaves ordinary apps, foreign windows, dialogs and existing desktops alone', async () => {
    const f = await fadeFixture();
    const existing = f.actor();
    f.fade.enable();
    for (const actor of [existing, f.actor('Files', false), f.actor('Deskspace', false), f.actor('Settings')]) {
        f.windowGroup.emit('child-added', actor);
        f.windowManager.emit('map', actor);
        assert.equal(actor.animation, undefined);
        assert.equal(actor.opacity, 255);
    }
    assert.equal(f.skipped.length, 0);
    f.fade.disable();
});

test('desktop fade can prepare from actor creation and restores visibility if disabled mid-fade', async () => {
    const f = await fadeFixture();
    f.fade.enable();
    const actor = Object.assign(new Signals(), {
        meta_window: {customJS_ding: {_desktopConfigured: true}}, opacity: 255,
        ease(params) { this.animation = params; },
        remove_transition() { this.animation.onStopped(); },
    });
    f.windowGroup.emit('child-added', actor);
    f.windowManager.emit('map', actor);
    assert.equal(actor.opacity, 0);
    f.fade.disable();
    assert.equal(actor.opacity, 255);
    assert.equal(actor.signals.size, 0);
    assert.equal(f.windowGroup.signals.size, 0);
    assert.equal(f.windowManager.signals.size, 1, 'only the desktop close handler remains');
    assert.equal(f.fade._actors.size, 0);
});

test('desktop fade forgets destroyed surfaces without touching their transitions', async () => {
    const f = await fadeFixture();
    f.fade.enable();
    const actor = f.actor();
    actor.emit('destroy');
    assert.equal(f.fade._actors.size, 0);
    f.fade.disable();
});

async function filesDockFixture() {
    const f = await fixture(1);
    let modifiers = 0;
    const desktop = new f.Window('Deskspace');
    desktop.workspace = f.workspaces[0];
    desktop.customJS_ding = {_desktopConfigured: true};
    const helper = new f.Window('Desktop', false, false);
    helper._deskspaceMetadataHelper = true;
    helper.skip_taskbar = true;
    const browser = new f.Window('Documents', false, false);
    const fileWindows = [helper, browser, desktop];
    class Icon extends Signals {
        connect_after(name, fn) { return this.connect(name, fn); }
    }
    const nativeClicks = [];
    let openWindow = async () => { throw new Error('No window supplied'); };
    const notifications = [];
    f.Main.notifyError = (...args) => notifications.push(args);
    class InjectionManager {
        constructor() { this.saved = new Map(); }
        overrideMethod(object, method, create) {
            this.saved.set(object, {method, original: object[method]});
            object[method] = create(object[method]);
        }
        restoreMethod(object, method) {
            const saved = this.saved.get(object);
            if (saved) { object[method] = saved.original; this.saved.delete(object); }
        }
        clear() { for (const [object, saved] of this.saved) this.restoreMethod(object, saved.method); }
    }
    const makeIcon = id => {
        const icon = Object.assign(new Icon(), {app: {get_id: () => id, get_windows: () => fileWindows}});
        icon.connect('clicked', (_icon, button) => nativeClicks.push({id, button}));
        return icon;
    };
    const files = makeIcon('org.gnome.Nautilus.desktop');
    const other = makeIcon('org.gnome.Terminal.desktop');
    const box = Object.assign(new Signals(), {children: [files, other], get_children() {
        return this.children.map(icon => ({child: {_delegate: icon}}));
    }});
    f.Main.overview.dash = {_box: box};
    const {FilesDockActivation} = await f.load('desktopDock.js', {
        'resource:///org/gnome/shell/ui/main.js': f.Main,
        'resource:///org/gnome/shell/extensions/extension.js': {InjectionManager},
        'gi://GLib': {default: {...f.GLib, get_home_dir: () => '/private-home'}},
        'gi://Gio': {default: {Cancellable, File: {new_for_path: path => ({get_uri: () => `file://${path}`})}}},
        './filesMetadataWindow.js': {openFilesWindow: (...args) => openWindow(...args)},
        'gi://Clutter': {default: {BUTTON_PRIMARY: 1, ModifierType: {CONTROL_MASK: 4},
            get_current_event: () => ({get_state: () => modifiers})}},
    });
    const dock = new FilesDockActivation();
    return {...f, dock, box, files, other, desktop, fileWindows, nativeClicks, makeIcon,
        setModifiers(value) { modifiers = value; }, notifications,
        setOpenWindow(callback) { openWindow = callback; }};
}

function filesMenu(f, action = true) {
    let native = 0;
    const item = Object.assign(new Signals(), {label: {text: 'New Window'}, activate() { native++; }});
    f.files.app.app_info = {list_actions: () => action ? ['new-window'] : []};
    f.files._menu = {_actionSection: {_getMenuItems: () => [item]}, _newWindowItem: item,
        _animateLaunch() {}, close() { this.closed = true; }};
    return {item, original: item.activate, native: () => native};
}

test('New Window Here captures the selected workspace and unmaximizes only its new browser', async () => {
    const f = await filesDockFixture();
    f.dock.enable();
    const menu = filesMenu(f);
    let created;
    f.setOpenWindow(async () => {
        created = new f.Window('Home', false, false);
        created.get_gtk_application_id = () => 'org.gnome.Nautilus';
        created.workspace = f.workspaces[0];
        created.maximized = 3;
        f.windowManager.emit('map', {meta_window: created});
        return created;
    });
    f.files.emit('menu-state-changed', true);
    assert.equal(menu.item.label.text, 'New Window Here');
    menu.item.activate();
    await Promise.all([...f.dock._requests].map(request => request.promise));
    assert.equal(created.workspace, f.workspaces[1]);
    assert.equal(created.maximized, 0);
    assert.equal(f.display.focus_window, created);
    assert.equal(menu.native(), 0, 'the native launch must not also create a second browser');
    assert.equal(f.dock._requests.size, 0);
    f.dock.disable();
    assert.equal(menu.item.label.text, 'New Window');
    assert.equal(menu.item.activate, menu.original);
});

test('New Window Here supports the generic menu entry and serializes repeated requests', async () => {
    const f = await filesDockFixture();
    f.dock.enable();
    const menu = filesMenu(f, false);
    const created = [];
    f.setOpenWindow(async () => {
        const window = new f.Window('Home', false, false);
        window.get_gtk_application_id = () => 'org.gnome.Nautilus';
        window.maximized = 3;
        created.push(window);
        f.windowManager.emit('map', {meta_window: window});
        return window;
    });
    f.files.emit('menu-state-changed', true);
    menu.item.activate();
    f.manager.active = f.workspaces[2];
    menu.item.activate();
    await Promise.all([...f.dock._requests].map(request => request.promise));
    assert.equal(created.length, 2);
    assert.equal(created[0].workspace, f.workspaces[1]);
    assert.equal(created[1].workspace, f.workspaces[2]);
    assert.equal(created.every(window => window.maximized === 0), true);
    f.dock.disable();
});

test('disable cancels pending Here placement, restores its menu, and leaves the browser open', async () => {
    const f = await filesDockFixture();
    f.dock.enable();
    const menu = filesMenu(f);
    let complete;
    const pending = new Promise(resolve => { complete = resolve; });
    f.setOpenWindow(() => pending);
    f.files.emit('menu-state-changed', true);
    menu.item.activate();
    const request = [...f.dock._requests][0];
    const browser = new f.Window('Home', false, false);
    browser.workspace = f.workspaces[0];
    f.dock.disable();
    complete(browser);
    await request.promise;
    assert.equal(request.cancellable.is_cancelled(), true);
    assert.equal(browser.workspace, f.workspaces[0]);
    assert.equal(f.display.focus_window, undefined);
    assert.equal(menu.item.activate, menu.original);
    assert.equal(menu.item.label.text, 'New Window');
    assert.equal(f.actors.some(actor => actor.get_meta_window() === browser), true);
    assert.equal(f.dock._requests.size, 0);
});

test('a failed Here launch reports the operation without moving another window', async () => {
    const f = await filesDockFixture();
    f.dock.enable();
    f.setOpenWindow(async () => { throw new Error('Files is unavailable'); });
    await f.dock._openHere();
    assert.deepEqual(f.notifications, [['Cannot open Files here', 'Files is unavailable']]);
    assert.equal(f.manager.active, f.workspaces[1]);
    assert.equal(f.dock._requests.size, 0);
    f.dock.disable();
});

test('cancelling a Here map wait releases its signals and timeout', async () => {
    const f = await filesDockFixture();
    f.dock.enable();
    const window = new f.Window('Home', false, false);
    const request = {cancellable: new Cancellable()};
    const before = f.windowManager.signals.size;
    const waiting = f.dock._waitForMap(window, request);
    request.cancellable.cancel();
    request.cancelWait();
    await assert.rejects(waiting, /cancelled/);
    assert.equal(f.windowManager.signals.size, before);
    assert.equal(window.signals.size, 0);
    assert.equal(f.timers.size, 0);
    f.dock.disable();
});

test('a Here map timeout releases its callbacks and reports the failed operation', async () => {
    const f = await filesDockFixture();
    f.dock.enable();
    const window = new f.Window('Home', false, false);
    f.setOpenWindow(async () => window);
    const pending = f.dock._openHere();
    await new Promise(resolve => setImmediate(resolve));
    f.flush();
    await pending;
    assert.equal(f.timers.size, 0);
    assert.equal(window.signals.size, 0);
    assert.deepEqual(f.notifications, [['Cannot open Files here', 'Files window did not map within five seconds.']]);
    f.dock.disable();
});

test('Files dock focuses authenticated Desktop on workspace 1 even with browser windows open', async () => {
    const f = await filesDockFixture();
    f.dock.enable();
    f.Main.overview.visible = true;
    f.files.emit('clicked', 1);
    assert.equal(f.nativeClicks.length, 1);
    assert.equal(f.manager.active, f.workspaces[0]);
    assert.equal(f.display.focus_window, f.desktop);
    assert.equal(f.Main.overview.visible, false);
    f.dock.disable();
});

test('Files activation hook preserves modified clicks, other apps, and a missing desktop', async () => {
    const f = await filesDockFixture();
    f.dock.enable();
    f.files.emit('clicked', 2);
    f.setModifiers(4);
    f.files.emit('clicked', 1);
    f.setModifiers(0);
    f.other.emit('clicked', 1);
    f.fileWindows.splice(f.fileWindows.indexOf(f.desktop), 1);
    f.files.emit('clicked', 1);
    assert.equal(f.nativeClicks.length, 4);
    assert.equal(f.manager.active, f.workspaces[1]);
    assert.equal(f.display.focus_window, undefined);
    assert.equal(f.other.signals.size, 1, 'other apps receive no activation hook');
    f.dock.disable();
});

test('Files dock removes hooks from replaced icons and restores native-only activation on disable', async () => {
    const f = await filesDockFixture();
    f.dock.enable();
    f.Main.overview.emit('showing');
    assert.equal(f.files.signals.size, 4, 'native handler, activation hook, destroy and menu handlers');
    f.box.children.shift();
    f.box.emit('child-removed');
    assert.equal(f.files.signals.size, 1);
    const replacement = f.makeIcon('org.gnome.Nautilus.desktop');
    f.box.children.push(replacement);
    f.box.emit('child-added');
    assert.equal(replacement.signals.size, 4);
    replacement.emit('destroy');
    assert.equal(replacement.signals.size, 1);
    f.dock.disable();
    assert.equal(f.dock._icons.size, 0);
    assert.equal(f.box.signals.size, 0);
    assert.equal(f.Main.overview.signals.size, 0);
});

async function dockFixture() {
    const f = await fixture();
    class Actor extends Signals {
        constructor() { super(); this._visible = true; this.children = []; }
        get visible() { return this._visible; }
        set visible(value) {
            if (value !== this._visible) {
                this._visible = value;
                this.emit('notify::visible');
            }
        }
        hide() { this.visible = false; }
        get_children() { return [...this.children]; }
    }
    const item = id => Object.assign(new Actor(), {
        child: {_delegate: {app: {get_id: () => id}}},
    });
    const box = new Actor();
    const favorite = item('org.gnome.Nautilus.desktop');
    const desktop = item('com.stevenjaycohen.deskspace.desktop');
    const separator = new Actor();
    box.children = [favorite, separator, desktop];
    f.Main.overview.dash = {_box: box, _separator: separator};
    const {DesktopDock} = await f.load('desktopDock.js', {
        'gi://GLib': {default: f.GLib},
        'resource:///org/gnome/shell/ui/main.js': f.Main,
    });
    const dock = new DesktopDock();
    const flush = () => {
        const callbacks = [...f.timers.values()];
        f.timers.clear();
        for (const callback of callbacks) callback();
    };
    return {...f, dock, box, favorite, desktop, separator, item, flush};
}

test('dock hides only Desktop and its empty separator, without changing the application', async () => {
    const f = await dockFixture();
    f.dock.enable();
    assert.equal(f.desktop.visible, false);
    assert.equal(f.favorite.visible, true);
    assert.equal(f.separator.visible, false);
    assert.equal(f.desktop.child._delegate.app.get_id(), 'com.stevenjaycohen.deskspace.desktop');
    f.desktop.visible = true;
    assert.equal(f.desktop.visible, false, 'keep the icon hidden if the dash shows it again');
    f.dock.disable();
    assert.equal(f.desktop.visible, true);
    assert.equal(f.separator.visible, true);
    assert.equal(f.desktop.signals.size, 0);
    assert.equal(f.box.signals.size, 0);
    assert.equal(f.Main.overview.signals.size, 0);
});

test('dock filters replacement Desktop icons and forgets destroyed actors', async () => {
    const f = await dockFixture();
    f.dock.enable();
    f.desktop.emit('destroy');
    f.box.children.pop();
    f.box.emit('child-removed', f.desktop);
    const replacement = f.item('com.stevenjaycohen.deskspace.desktop');
    f.box.children.push(replacement);
    f.box.emit('child-added', replacement);
    assert.equal(f.timers.size, 1, 'coalesce dash updates');
    f.flush();
    assert.equal(replacement.visible, false);
    assert.equal(f.dock._hidden.has(f.desktop), false);
    f.dock.disable();
    assert.equal(replacement.visible, true);
});

test('dock separator remains available for other running apps', async () => {
    const f = await dockFixture();
    f.dock.enable();
    const other = f.item('org.gnome.Terminal.desktop');
    f.box.children.push(other);
    f.box.emit('child-added', other);
    f.flush();
    assert.equal(f.separator.visible, true);
    assert.equal(other.visible, true);
    f.box.children.pop();
    f.box.emit('child-removed', other);
    f.flush();
    assert.equal(f.separator.visible, false);
    f.dock.disable();
});

test('dock disable cancels pending callbacks and tolerates a destroyed container', async () => {
    const f = await dockFixture();
    f.dock.enable();
    f.Main.overview.emit('showing');
    assert.equal(f.timers.size, 1);
    f.box.emit('destroy');
    f.dock.disable();
    assert.equal(f.timers.size, 0);
    assert.equal(f.desktop.visible, true);
    assert.equal(f.dock._hidden.size, 0);
});

test('Overview visibility relay creates no preview actors and cleans up when disabled', async () => {
    const f = await fixture();
    const changes = [];
    const {OverviewStyle} = await f.load('overviewStyle.js', {
        'resource:///org/gnome/shell/ui/main.js': f.Main,
        'resource:///org/gnome/shell/ui/windowPreview.js': {WindowPreview: class {}},
    });
    const relay = new OverviewStyle(active => changes.push(active));
    relay.enable();
    f.Main.overview.emit('showing');
    f.Main.overview.emit('showing');
    assert.equal(relay.active, true);
    f.Main.overview.emit('hiding');
    f.Main.overview.emit('hidden');
    assert.deepEqual(changes, [true, false]);
    f.Main.overview.emit('showing');
    relay.disable();
    assert.deepEqual(changes, [true, false, true, false]);
    assert.equal(f.Main.overview.signals.size, 0);
    assert.equal(f.windowManager.signals.size, 1, 'only the desktop close handler remains');
    f.Main.overview.visible = true;
    relay.enable();
    assert.equal(relay.active, true);
    relay.disable();
});

test('Overview shadow styles only owned native previews and restores styles on exit', async () => {
    const f = await fixture();
    class Actor extends Signals {
        constructor(children = []) { super(); this.children = children; }
        get_children() { return [...this.children]; }
    }
    class WindowPreview extends Actor {
        constructor(owned) {
            super();
            this.metaWindow = {customJS_ding: {_desktopConfigured: owned}};
            this.style = 'color: white;';
        }
        get_style() { return this.style; }
        set_style(style) { this.style = style; }
    }
    const desktop = new WindowPreview(true);
    const application = new WindowPreview(false);
    const root = new Actor([desktop, application]);
    f.Main.layoutManager.overviewGroup = root;
    const {OverviewStyle} = await f.load('overviewStyle.js', {
        'resource:///org/gnome/shell/ui/main.js': f.Main,
        'resource:///org/gnome/shell/ui/windowPreview.js': {WindowPreview},
    });
    const relay = new OverviewStyle(() => {});
    relay.enable();
    f.Main.overview.emit('showing');
    assert.match(desktop.style, /box-shadow:/);
    assert.equal(application.style, 'color: white;');
    assert.equal(root.children.length, 2, 'no decoration actors added');
    const later = new WindowPreview(true);
    root.children.push(later);
    root.emit('child-added', later);
    assert.match(later.style, /box-shadow:/);
    root.children.pop();
    root.emit('child-removed', later);
    assert.equal(later.style, 'color: white;');
    assert.equal(later.signals.size, 0);
    f.Main.overview.emit('hiding');
    assert.equal(desktop.style, 'color: white;');
    assert.equal(root.signals.size, 0);
    assert.equal(desktop.signals.size, 0);
    f.Main.overview.emit('showing');
    desktop.style = 'color: red;';
    relay.disable();
    assert.equal(desktop.style, 'color: red;', 'preserve subsequent styling by another owner');
    assert.equal(root.signals.size, 0);
    assert.equal(f.Main.overview.signals.size, 0);
});

test('startup hides only Desktop previews through Overview exit and restores normal later previews', async () => {
    const f = await fixture();
    class Actor extends Signals {
        constructor(children = []) { super(); this.children = children; }
        get_children() { return [...this.children]; }
    }
    class WindowPreview extends Actor {
        constructor(owned) {
            super();
            this.metaWindow = {customJS_ding: {_desktopConfigured: owned}};
            this.opacity = 255;
            this.style = null;
        }
        get_style() { return this.style; }
        set_style(style) { this.style = style; }
    }
    const desktop = new WindowPreview(true);
    const application = new WindowPreview(false);
    const root = new Actor([desktop, application]);
    f.Main.layoutManager.overviewGroup = root;
    const {OverviewStyle} = await f.load('overviewStyle.js', {
        'resource:///org/gnome/shell/ui/main.js': f.Main,
        'resource:///org/gnome/shell/ui/windowPreview.js': {WindowPreview},
    });
    let pending = true;
    const relay = new OverviewStyle(() => {}, () => pending);
    relay.enable();
    f.Main.overview.emit('showing');
    pending = false;
    assert.equal(desktop.opacity, 0);
    assert.equal(application.opacity, 255);
    const secondary = new WindowPreview(true);
    root.children.push(secondary);
    root.emit('child-added', secondary);
    assert.equal(secondary.opacity, 0, 'late secondary previews share startup suppression');
    f.Main.overview.emit('hiding');
    assert.equal(desktop.opacity, 0, 'keep hidden throughout the Overview exit animation');
    f.Main.overview.emit('hidden');
    assert.equal(desktop.opacity, 255);
    assert.equal(secondary.opacity, 255);
    f.Main.overview.emit('showing');
    assert.equal(desktop.opacity, 255, 'ordinary Overview use must remain visible');
    relay.disable();
    pending = true;
    relay.enable();
    f.Main.overview.emit('showing');
    assert.equal(desktop.opacity, 0);
    relay.disable();
    assert.equal(desktop.opacity, 255, 'disabling during startup must restore previews too');
    assert.equal(desktop.signals.size, 0);
});

test('opaque background CSS class applies only to Desktop and is removed on Overview exit', async () => {
    const f = await fixture();
    const {DesktopGrid} = await f.load('app/desktopGrid.js', {
        'gi://GObject': {default: {registerClass() {}}},
        'gi://Gtk?version=4.0': {default: {Widget: class {}}},
        './signalManager.js': {SignalManager: class {}},
    });
    const grid = Object.create(DesktopGrid.prototype);
    grid._asDesktop = true;
    const classes = new Set(['desktopwindow']);
    grid._window = {add_css_class: name => classes.add(name), remove_css_class: name => classes.delete(name)};
    grid.setOverviewActive(true);
    assert.equal(classes.has('overview-background'), true);
    grid.setOverviewActive(false);
    assert.deepEqual([...classes], ['desktopwindow']);
    grid._asDesktop = false;
    grid.setOverviewActive(true);
    assert.equal(classes.has('overview-background'), false);
});

test('D-Bus initial Overview state and transitions reach the existing GTK grids', async () => {
    const f = await fixture();
    const control = new Signals();
    control.get_action_state = () => ({get_boolean: () => true});
    control.list_actions = () => control.emit('action-added', 'desktopOverviewActive');
    const {DesktopManager} = await f.load('app/desktopManager.js', {
        './dbusUtils.js': {extensionControl: control},
    });
    const manager = Object.create(DesktopManager.prototype);
    const states = [];
    const grid = {setOverviewActive: active => states.push(active)};
    manager._desktops = [grid];
    manager._dbusAdvertiseUpdate();
    control.emit('action-state-changed', 'desktopOverviewActive', {get_boolean: () => false});
    assert.deepEqual(states, [true, false]);
    assert.equal(manager._desktops[0], grid);
});

async function backgroundFixture() {
    const f = await fixture();
    const settings = Object.assign(new Signals(), {
        values: {'picture-uri': 'file:///light.jpg', 'picture-uri-dark': 'file:///dark.jpg',
            'primary-color': '#000000000000', 'picture-options': 'zoom'},
        get_string(key) { return this.values[key]; },
    });
    const style = Object.assign(new Signals(), {dark: false, get_dark() { return this.dark; }});
    const providers = new Set();
    const {backgroundCss, OverviewBackground} = await f.load('app/overviewBackground.js', {
        'gi://Gio': {default: {
            Settings: class { constructor() { return settings; } },
            File: {new_for_uri: uri => ({
                get_path: () => uri.startsWith('file:///') ? uri.slice(7) : null,
                get_uri: () => uri,
                query_exists: () => !uri.includes('missing'),
            })},
        }},
        'gi://Gdk?version=4.0': {default: {
            RGBA: class {
                parse(value) { this.alpha = 0.2; return value !== 'invalid'; }
                to_string() { assert.equal(this.alpha, 1); return 'rgb(0,0,0)'; }
            },
            Display: {get_default: () => ({})},
        }},
        'gi://Gtk?version=4.0': {default: {
            CssProvider: class { load_from_string(css) { this.css = css; } },
            STYLE_PROVIDER_PRIORITY_APPLICATION: 600,
            StyleContext: {
                add_provider_for_display: (_display, provider) => providers.add(provider),
                remove_provider_for_display: (_display, provider) => providers.delete(provider),
            },
        }},
    });
    return {backgroundCss, OverviewBackground, settings, style, providers};
}

test('desktop wallpaper is rendered as an opaque GTK background with native image placement', async () => {
    const {backgroundCss} = await backgroundFixture();
    const css = backgroundCss('file:///wallpaper.jpg', '#000000000000', 'zoom');
    assert.match(css, /window[.]desktopwindow[.]overview-background/);
    assert.match(css, /background-color: rgb/);
    assert.match(css, /url\("file:\/\/\/wallpaper.jpg"\)/);
    assert.match(css, /background-size: cover/);
    assert.match(css, /border-radius: 24px/);
    assert.doesNotMatch(css, /rgba|border:|opacity/);
    assert.match(backgroundCss('file:///wallpaper.jpg', 'invalid', 'scaled'), /background-size: contain/);
    assert.match(backgroundCss('file:///wallpaper.jpg', '#000', 'wallpaper'), /background-repeat: repeat/);
});

test('unsupported, remote, absent wallpaper and none mode use the solid color fallback', async () => {
    const {backgroundCss} = await backgroundFixture();
    for (const [uri, mode] of [['file:///slideshow.xml', 'zoom'], ['https://example.test/image.jpg', 'zoom'],
        ['file:///missing.jpg', 'zoom'], ['file:///image.jpg', 'none'], ['', 'zoom'], ['file:///image.jpg', 'spanned']]) {
        assert.match(backgroundCss(uri, '#000', mode), /background-image: none/);
    }
});

test('wallpaper CSS updates for light/dark and background changes, and disconnects on shutdown', async () => {
    const f = await backgroundFixture();
    const background = new f.OverviewBackground(f.style);
    assert.match(background._provider.css, /light.jpg/);
    f.style.dark = true;
    f.style.emit('notify::dark');
    assert.match(background._provider.css, /dark.jpg/);
    f.settings.values['picture-uri-dark'] = 'file:///new-dark.jpg';
    f.settings.emit('changed', 'picture-uri-dark');
    assert.match(background._provider.css, /new-dark.jpg/);
    background.destroy();
    assert.equal(f.providers.size, 0);
    assert.equal(f.settings.signals.size, 0);
    assert.equal(f.style.signals.size, 0);
});

module.exports = {fixture};


test('re-enable cannot revive a launch awaiting the previous application discovery', async () => {
    const {extension, setDiscovery} = await startupFixture(true);
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    setDiscovery(() => pending);
    let launches = 0;
    extension._launchDesktopProcess = () => launches++;
    extension.launchDesktop();
    extension.data.launchCancellable.cancel();
    extension.data.launchCancellable = new Cancellable();
    extension.launchDesktop();
    finish();
    await pending;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(launches, 1, 'only the new enable cycle may launch');
});

async function subprocessFixture(exitStatus = 0, logging = false) {
    const warnings = [];
    const settings = {get_boolean: key => {
        assert.equal(key, 'debug-logging');
        return logging;
    }};
    const f = await fixture(1, {...console, warn: message => warnings.push(message)});
    const notifications = [];
    f.Main.notifyError = (...args) => notifications.push(args);
    const reads = [];
    let wait;
    let closes = 0;
    let exits = 0;
    let spawnError = null;
    const signals = [];
    const cancelled = () => Object.assign(new Error('cancelled'), {matches: () => true});
    const stream = {
        read_line_async(_priority, cancellable, callback) { reads.push({cancellable, callback}); },
        read_line_finish_utf8(result) {
            if (result.error) throw result.error;
            return [result.line, result.line?.length ?? 0];
        },
        close() { closes++; },
    };
    const process = {
        get_stdout_pipe: () => stream,
        wait_async(cancellable, callback) { wait = {cancellable, callback}; },
        wait_finish(result) { if (result.error) throw result.error; return true; },
        get_if_exited: () => true,
        get_exit_status: () => exitStatus,
        get_term_sig: () => 9,
        send_signal: signal => signals.push(signal),
        force_exit: () => signals.push('force'),
    };
    f.Main.layoutManager.monitors = [{}];
    const {LaunchSubprocess, default: ExtensionClass} = await f.load('extension.js', {
        'gi://Gio': {default: {
            Cancellable, IOErrorEnum: {CANCELLED: 1},
            SubprocessFlags: {STDOUT_PIPE: 1, STDERR_MERGE: 2},
            SubprocessLauncher: class {close() {} set_cwd() {}},
            DataInputStream: {new: () => stream},
        }},
        'gi://GLib': {default: f.GLib},
        'gi://Meta': {default: {WaylandClient: {new_subprocess: () => {
            if (spawnError) throw spawnError;
            return {get_subprocess: () => process, owns_window: () => true};
        }}}},
        'resource:///org/gnome/shell/extensions/extension.js': {Extension: class {}},
        'resource:///org/gnome/shell/ui/main.js': f.Main,
        './workspaceBehaviors.js': {WorkspaceBehaviors: class {}},
        './overviewStyle.js': {OverviewStyle: class {}},
    }, '\nexport {LaunchSubprocess};\n');
    const wrapper = new LaunchSubprocess(0, 'test', () => exits++, settings);
    wrapper.spawnv(['desktop']);
    return {...f, wrapper, process, stream, reads, signals, ExtensionClass, notifications, warnings, settings,
        setLogging(value) { logging = value; },
        setSpawnError(error) { spawnError = error; },
        closes: () => closes, exits: () => exits,
        completeRead(line) {
            const read = reads.shift();
            read.callback(stream, read.cancellable.is_cancelled() ? {error: cancelled()} : {line});
        },
        completeWait() {
            wait.callback(process, wait.cancellable.is_cancelled() ? {error: cancelled()} : {});
        },
    };
}

test('subprocess EOF closes its pipe instead of scheduling another read', async () => {
    const f = await subprocessFixture();
    f.completeRead(null);
    assert.equal(f.reads.length, 0);
    assert.equal(f.closes(), 1);
    f.wrapper.destroy();
    assert.equal(f.timers.size, 0);
});

test('subprocess destroy cancels wait/read/watchdog and prevents relaunch', async () => {
    const f = await subprocessFixture(0, true);
    assert.equal(f.timers.size, 1);
    f.wrapper.destroy();
    assert.equal(f.timers.size, 0);
    assert.deepEqual(f.signals, [15]);
    f.completeWait();
    f.completeRead('late output');
    assert.equal(f.closes(), 1);
    assert.equal(f.exits(), 0);
    assert.equal(f.wrapper.subprocess, null);
    assert.equal(f.wrapper._waylandClient, null);
    f.flush();
    assert.deepEqual(f.warnings, [], 'intentional shutdown must not report a crash or timeout');
});

test('natural subprocess exit releases resources and invokes its owner once', async () => {
    const f = await subprocessFixture();
    f.completeWait();
    f.completeRead(null);
    assert.equal(f.exits(), 1);
    assert.equal(f.timers.size, 0);
    assert.equal(f.closes(), 1);
    assert.deepEqual(f.signals, [], 'do not signal a process already reaped');
});

async function thumbnailFixture(asyncAPI = true) {
    const f = await fixture();
    const jobs = [];
    const cache = new Map();
    let failed = 0;
    const cancelled = () => Object.assign(new Error('cancelled'), {matches: () => true});
    const factory = {
        lookup: uri => cache.get(uri) ?? null,
        can_thumbnail: () => true,
        has_valid_failed_thumbnail: () => false,
        generate_thumbnail_async(uri, contentType, cancellable, callback) {
            jobs.push({kind: 'generate', uri, cancellable, callback});
        },
        generate_thumbnail_finish(result) { if (result.error) throw result.error; return {}; },
        save_thumbnail_async(_pixbuf, uri, _modified, cancellable, callback) {
            jobs.push({kind: 'save', uri, cancellable, callback});
        },
        save_thumbnail_finish(result) { if (result.error) throw result.error; },
        create_failed_thumbnail_async(uri, _modified, cancellable, callback) {
            failed++; jobs.push({kind: 'failed', uri, cancellable, callback});
        },
        create_failed_thumbnail_finish(result) { if (result.error) throw result.error; },
        create_failed_thumbnail() { failed++; },
    };
    if (!asyncAPI) delete factory.generate_thumbnail_async;
    const processes = [];
    const Gio = {Cancellable, FileQueryInfoFlags: {NONE: 0}, IOErrorEnum: {CANCELLED: 1},
        Subprocess: class {
            constructor() { this.killed = false; processes.push(this); }
            init() {}
            wait_check_async(cancellable, callback) { this.wait = {cancellable, callback}; }
            wait_check_finish(result) { if (result.error) throw result.error; return true; }
            force_exit() { this.killed = true; }
        },
    };
    const GLib = {...f.GLib, build_filenamev: parts => parts.join('/')};
    const {ThumbnailLoader} = await f.load('app/thumbnails.js', {
        'gi://Gio': {default: Gio}, 'gi://GLib': {default: GLib},
        'gi://GnomeDesktop?version=4.0': {default: {
            DesktopThumbnailSize: {NORMAL: 1, LARGE: 2},
            DesktopThumbnailFactory: {new: () => factory},
        }},
    });
    const loader = new ThumbnailLoader({}, '/app');
    const file = (uri = 'file:///image') => ({
        uri, path: '/image', displayName: 'image', modifiedTime: 12, attributeContentType: 'image/png',
        file: {query_exists: () => true, query_info: () => ({
            get_attribute_uint64: () => 12, get_content_type: () => 'image/png',
        })},
    });
    return {...f, loader, jobs, cache, file, processes, failed: () => failed,
        complete() {
            const job = jobs.shift();
            job.callback(factory, job.cancellable.is_cancelled() ? {error: cancelled()} : {});
        },
    };
}

test('thumbnail queue snapshots inputs and cancellation removes a queued icon immediately', async () => {
    const f = await thumbnailFixture();
    const first = new Cancellable();
    const second = new Cancellable();
    const one = f.loader.getThumbnail(f.file(), first);
    const file = f.file('file:///second');
    const two = f.loader.getThumbnail(file, second);
    assert.notEqual(f.loader._thumbList[0].data, file);
    f.loader.cancel(second);
    assert.equal(await two, null);
    assert.equal(f.loader._thumbList.length, 0);
    f.loader.cancel(first);
    assert.equal(await one, null);
    f.complete();
    assert.equal(f.failed(), 0, 'cancellation must not mark a valid file as failed');
    assert.equal(f.timers.size, 0);
});

test('cancelling an active thumbnail cannot disturb the next job with a late completion', async () => {
    const f = await thumbnailFixture();
    const token = new Cancellable();
    const one = f.loader.getThumbnail(f.file(), token);
    const two = f.loader.getThumbnail(f.file('file:///next'), new Cancellable());
    f.loader.cancel(token);
    assert.equal(await one, null);
    f.complete(); // cancelled generation from the first job
    assert.equal(f.loader._activeRequest.data.uri, 'file:///next');
    f.complete(); // next generation -> save
    f.cache.set('file:///next', '/cache/next');
    f.complete();
    assert.equal(await two, '/cache/next');
    assert.equal(f.failed(), 0);
    assert.equal(f.timers.size, 0);
    assert.equal(f.loader._requests.size, 0);
});

test('thumbnail timeout marks failure once and always settles the waiting promise', async () => {
    const f = await thumbnailFixture();
    const pending = f.loader.getThumbnail(f.file(), new Cancellable());
    const [id, timeout] = [...f.timers][0];
    f.timers.delete(id);
    timeout();
    f.complete(); // cancelled generation -> one failed marker
    assert.equal(f.failed(), 1);
    f.complete();
    assert.equal(await pending, null);
    assert.equal(f.loader._requests.size, 0);
    assert.equal(f.timers.size, 0);
});

test('cancelling a subprocess thumbnail terminates the helper and ignores its late wait', async () => {
    const f = await thumbnailFixture(false);
    const token = new Cancellable();
    const pending = f.loader.getThumbnail(f.file(), token);
    const proc = f.processes[0];
    f.loader.cancel(token);
    assert.equal(await pending, null);
    assert.equal(proc.killed, true);
    const error = Object.assign(new Error('cancelled'), {matches: () => true});
    proc.wait.callback(proc, {error});
    assert.equal(f.failed(), 0);
    assert.equal(f.timers.size, 0);
});


async function iconLifecycleFixture() {
    const f = await fixture();
    const signalManager = await f.load('app/signalManager.js', {});
    const Gio = {Cancellable, IOErrorEnum: {CANCELLED: 1}, FileQueryInfoFlags: {NONE: 0}};
    const {desktopIconItem} = await f.load('app/desktopIconItem.js', {
        'gi://Gio': {default: Gio},
        './signalManager.js': signalManager,
        './enums.js': {FileType: {USER_DIRECTORY_TRASH: 1}},
        './preferences.js': {nautilusSettings: {get_string: () => 'always'}},
    });
    let finishThumbnail;
    const thumbnail = new Promise(resolve => { finishThumbnail = resolve; });
    const manager = {thumbnailLoader: {
        getThumbnail: () => thumbnail, cancel: token => token.cancel(),
    }};
    const item = new desktopIconItem(manager, 0);
    item.container = {};
    item._icon = {set_paintable() { assert.fail('released icon must not be updated'); }};
    item._fileInfo = {get_attribute_as_string: () => null};
    return {...f, Gio, signalManager, desktopIconItem, item, finishThumbnail};
}

test('destroying an icon cancels its thumbnail continuation before releasing GTK references', async () => {
    const f = await iconLifecycleFixture();
    const pending = f.item._updateIcon();
    const token = f.item._iconCancellable;
    const lifetime = f.item._itemCancellable;
    f.item._onDestroy();
    f.finishThumbnail('/late/thumbnail');
    await pending;
    assert.equal(token.is_cancelled(), true);
    assert.equal(lifetime.is_cancelled(), true);
    assert.equal(f.item.container, null);
    assert.equal(f.item._desktopManager, null);
    assert.equal(f.item._signal_list.length, 0);
});

test('successful image IO delivered after icon destruction cannot touch the released widget', async () => {
    const f = await iconLifecycleFixture();
    let complete;
    const bytes = new Promise(resolve => { complete = resolve; });
    const token = new Cancellable();
    f.item._iconCancellable = token;
    const pending = f.item._loadImageAsIcon({load_bytes_async: () => bytes}, token);
    f.item._onDestroy();
    complete([{}]);
    assert.equal(await pending, false);
});

test('stale metadata success neither updates a destroyed icon nor clears a replacement request', async () => {
    const f = await iconLifecycleFixture();
    const {FileItem} = await f.load('app/fileItem.js', {
        'gi://Gio': {default: f.Gio},
        'gi://GLib': {default: f.GLib},
        './desktopIconItem.js': {desktopIconItem: f.desktopIconItem},
        './enums.js': {DEFAULT_ATTRIBUTES: 'standard::*'},
    });
    Object.setPrototypeOf(f.item, FileItem.prototype);
    const queries = [];
    let updates = 0;
    const file = {
        query_info_async(_attributes, _flags, _priority, token, callback) { queries.push({token, callback}); },
        query_info_finish: result => result,
    };
    f.item._file = file;
    f.item._updateMetadataFromFileInfo = () => updates++;
    f.item._updateName = () => updates++;
    f.item._refreshMetadataAsync(false);
    f.item._refreshMetadataAsync(false);
    const current = f.item._queryFileInfoCancellable;
    queries[0].callback(file, {});
    assert.equal(f.item._queryFileInfoCancellable, current);
    assert.equal(updates, 0);
    f.item._onDestroy();
    queries[1].callback(file, {});
    assert.equal(updates, 0);
    assert.equal(current.is_cancelled(), true);
});

test('destroying a grid cancels a pending drop before disconnecting and releasing its window', async () => {
    const f = await fixture();
    const signalManager = await f.load('app/signalManager.js', {});
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    const {DesktopGrid} = await f.load('app/desktopGrid.js', {
        'gi://GObject': {default: {registerClass() {}}},
        'gi://Gio': {default: {Cancellable}},
        'gi://Gtk?version=4.0': {default: {
            Widget: class {}, DropTargetAsync: class extends Signals {set_actions() {} set_formats() {}},
        }},
        'gi://Gdk?version=4.0': {default: {ContentFormats: {new: () => ({})}, DragAction: {MOVE: 1, COPY: 2, ASK: 4}}},
        './signalManager.js': signalManager,
        './enums.js': {MIME_TYPES: []},
        './dndClipboardUtils.js': {manageIconDrop: () => pending, setDropActions: () => () => 1},
    });
    const grid = Object.create(DesktopGrid.prototype);
    Object.assign(grid, {_signal_list: [], _dropCancellables: new Set(), _fileItems: {},
        _desktopManager: {}, _container: {}, _paintContainer: {},
        _window: {destroy() { assert.equal(grid._signal_list.length, 0); }},
    });
    let target;
    grid.setDropDestination({add_controller(value) { target = value; }, add_css_class() {}});
    const handler = [...target.signals.values()].find(signal => signal.name === 'drop').fn;
    const dropping = handler(target, {}, 0, 0);
    const token = [...grid._dropCancellables][0];
    grid.destroy();
    finish({action: 1});
    assert.equal(await dropping, false);
    assert.equal(token.is_cancelled(), true);
    assert.equal(grid._window, null);
    assert.equal(grid._desktopManager, null);
    assert.equal(target.signals.size, 0);
});

async function metadataHelperFixture() {
    const f = await fixture(0, {log() {}, warn() {}, error() {}});
    class Token extends Signals {
        cancel() { this.cancelled = true; this.emit('cancelled'); }
        is_cancelled() { return Boolean(this.cancelled); }
    }
    class Variant {
        constructor(_type, value) { this.value = value; }
        deep_unpack() { return this.value; }
    }
    let appeared;
    let unwatched = 0;
    const {FilesMetadataWindow} = await f.load('filesMetadataWindow.js', {
        'gi://Gio': {default: {Cancellable: Token, File: {new_for_path: path => ({get_uri: () => `file://${path}`})},
            DBus: {session: {}}, BusNameWatcherFlags: {NONE: 0},
            bus_watch_name_on_connection(_connection, _name, _flags, callback) { appeared = callback; return 7; },
            bus_unwatch_name(id) { assert.equal(id, 7); unwatched++; }}},
        'gi://GLib': {default: {...f.GLib, Variant, UserDirectory: {DIRECTORY_DESKTOP: 0},
            get_user_special_dir: () => '/Desktop', get_monotonic_time: () => 0}},
        'gi://GObject': {default: {Object: {prototype: Signals.prototype}, signal_handler_disconnect: (object, id) => object.disconnect(id)}},
    });
    const helper = new FilesMetadataWindow();
    const calls = [];
    helper._call = async (path, iface, method, parameters) => { calls.push({path, iface, method, parameters}); };
    let queries = 0;
    helper._paths = async () => ++queries === 1 ? ['/existing'] : ['/existing', '/helper'];
    const window = Object.assign(new Signals(), {
        hide_from_window_list() { this.hidden = true; }, stick() { this.sticky = true; },
        inhibit_mapped() { this.inhibited = true; },
    });
    helper._waitForWindow = async () => window;
    return {...f, helper, calls, window, FilesMetadataWindow,
        appeared: owner => appeared(null, 'org.gnome.Nautilus', owner), unwatched: () => unwatched};
}

test('Files metadata helper hides its own new window and closes only that path on disable', async () => {
    const {helper, calls, window} = await metadataHelperFixture();
    await helper.enable();
    assert.equal(window.hidden && window.sticky && window.inhibited, true);
    assert.equal(helper._path, '/helper');
    assert.deepEqual(Array.from(calls[0].parameters.deep_unpack()[0]), ['file:///Desktop']);
    helper.disable();
    assert.equal(window.signals.size, 0);
    assert.equal(helper._cancellable.is_cancelled(), true);
    assert.equal(calls[1].path, '/helper');
    assert.equal(calls[1].parameters.deep_unpack()[0], 'close-current-view');
    assert.equal(helper._window, null);
    helper.disable();
    assert.equal(calls.length, 2);
});

test('disable during an irrevocable Files Open request closes its late window without hiding another', async () => {
    const {helper, calls, window} = await metadataHelperFixture();
    let complete;
    helper._call = async (path, iface, method) => {
        calls.push({path, method});
        if (method === 'Open') await new Promise(resolve => { complete = resolve; });
    };
    const opening = helper.enable();
    await new Promise(resolve => setImmediate(resolve));
    helper.disable();
    complete();
    await opening;
    assert.equal(window.hidden, undefined);
    assert.equal(helper._window, null);
    assert.deepEqual(calls.map(call => call.method), ['Open', 'Activate']);
    assert.equal(calls[1].path, '/helper');
});

test('a new Nautilus bus owner restores the helper once and disable removes its owner watch', async () => {
    const f = await metadataHelperFixture();
    await f.helper.enable();
    f.helper._owner = ':1.old';
    f.window.emit('unmanaged');
    let queries = 0;
    f.helper._paths = async () => ++queries === 1 ? ['/browser'] : ['/browser', '/new-helper'];
    f.appeared(':1.new');
    await new Promise(resolve => setImmediate(resolve));
    await f.helper._pending;
    assert.equal(f.helper._owner, ':1.new');
    assert.equal(f.helper._path, '/new-helper');
    assert.equal(f.calls.filter(call => call.method === 'Open').length, 2);
    f.appeared(':1.new');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.calls.filter(call => call.method === 'Open').length, 2);
    f.helper.disable();
    assert.equal(f.unwatched(), 1);
    f.appeared(':1.later');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.calls.filter(call => call.method === 'Open').length, 2);
});

test('a browser opening on the same Files service restores a helper closed by Quit', async () => {
    const f = await metadataHelperFixture();
    await f.helper.enable();
    f.helper._owner = ':1.same';
    f.window.emit('unmanaged');
    let queries = 0;
    f.helper._paths = async () => ++queries === 1 ? ['/browser'] : ['/browser', '/restored-helper'];
    const browser = new f.Window('Documents', false, false);
    browser.get_gtk_unique_bus_name = () => ':1.same';
    browser.get_gtk_application_id = () => 'org.gnome.Nautilus';
    f.windowManager.emit('map', {meta_window: browser});
    await new Promise(resolve => setImmediate(resolve));
    await f.helper._pending;
    assert.equal(f.helper._path, '/restored-helper');
    assert.equal(f.calls.filter(call => call.method === 'Open').length, 2);
    f.helper.disable();
    assert.equal(f.helper._browserMapId, 0);
});

test('ambiguous concurrent Files windows are left untouched instead of guessed from their titles', async () => {
    const {helper, calls, window} = await metadataHelperFixture();
    let queries = 0;
    helper._paths = async () => ++queries === 1 ? ['/existing'] : ['/existing', '/user-window', '/helper'];
    helper._call = async (_path, _iface, method) => {
        calls.push({method});
        return {deep_unpack: () => [{deep_unpack: () => ({'/user-window': ['file:///Desktop'], '/helper': ['file:///Desktop']})}]};
    };
    await helper.enable();
    assert.equal(window.hidden, undefined);
    assert.equal(helper._path, null);
    assert.deepEqual(calls.map(call => call.method), ['Open', 'Get']);
    helper.disable();
});

test('concurrent new browser and helper are identified by their exported folders', async () => {
    const {helper, calls, window} = await metadataHelperFixture();
    let queries = 0;
    helper._paths = async () => ++queries === 1 ? [] : ['/browser', '/helper'];
    helper._call = async (_path, _iface, method) => {
        calls.push({method});
        return {deep_unpack: () => [{deep_unpack: () => ({'/browser': ['file:///Documents'], '/helper': ['file:///Desktop']})}]};
    };
    await helper.enable();
    assert.equal(helper._path, '/helper');
    assert.equal(window.hidden, true);
    helper.disable();
});

test('cancelling the helper map wait releases its signal and timeout before closing', async () => {
    const f = await metadataHelperFixture();
    const helper = new f.FilesMetadataWindow();
    helper._owner = ':1.100';
    helper._path = '/helper';
    const existingSignals = f.windowManager.signals.size;
    const pending = helper._waitForWindow();
    helper._cancellable.cancel();
    await assert.rejects(pending, /cancelled/);
    assert.equal(helper._cancellable.signals.size, 0);
    assert.equal(f.windowManager.signals.size, existingSignals);
    assert.equal(f.timers.size, 0);
});

test('file drop defaults match Files for filesystem boundaries and source deletion permissions', async () => {
    const f = await fixture();
    let sourceFs = 'local', targetFs = 'local', deletable = true;
    const source = {query_info_async_promise: async () => ({
        get_attribute_string: () => sourceFs, get_attribute_boolean: () => deletable,
    })};
    const target = {get_uri: () => 'file:///Desktop', query_info_async_promise: async () => ({get_attribute_string: () => targetFs})};
    const {defaultFileDropAction} = await f.load('app/dndClipboardUtils.js', {
        'gi://GLib': {default: f.GLib},
        'gi://Gio': {default: {File: {new_for_uri: () => source}, FileQueryInfoFlags: {NONE: 0}}},
        'gi://Gdk?version=4.0': {default: {DragAction: {COPY: 1, MOVE: 2}}},
    });
    const choose = () => defaultFileDropAction(['file:///Documents/a.txt'], target, new Cancellable());
    assert.equal(await choose(), 2);
    targetFs = 'external';
    assert.equal(await choose(), 1);
    targetFs = 'local';
    deletable = false;
    assert.equal(await choose(), 1);
    deletable = true;
    sourceFs = null;
    assert.equal(await choose(), 1);
    assert.equal(await defaultFileDropAction([], target, null), 1);
    assert.equal(await defaultFileDropAction(['trash:///a.txt'], target, null), 2);
});

test('desktop background honors the negotiated copy or move instead of overriding Ctrl-copy', async () => {
    const f = await fixture();
    const operations = [];
    const {DesktopManager} = await f.load('app/desktopManager.js', {
        './enums.js': {DndTargetInfo: {URI_LIST: 'text/uri-list'}},
        './desktopIconsUtil.js': {getDesktopDir: () => ({get_uri: () => 'file:///Desktop'})},
        './dbusUtils.js': {RemoteFileOperations: {
            MoveURIsRemote: (...args) => operations.push(['move', ...args]),
            CopyURIsRemote: (...args) => operations.push(['copy', ...args]),
        }},
    });
    const manager = Object.assign(Object.create(DesktopManager.prototype), {
        onDragLeave() {}, clearFileCoordinates() {}, desktopFsId: 'local',
    });
    const info = {mimetype: 'text/uri-list', filelist: ['file:///Documents/a.txt']};
    manager.onDragDataReceived(info, 0, 0, false);
    manager.onDragDataReceived(info, 0, 0, true);
    assert.deepEqual(operations.map(operation => operation[0]), ['copy', 'move']);
});

test('drop handling preserves explicit actions and uses the filesystem default for ambiguous actions', async () => {
    const f = await fixture();
    const {manageIconDrop} = await f.load('app/dndClipboardUtils.js', {
        'gi://GLib': {default: f.GLib},
        'gi://Gdk?version=4.0': {default: {DragAction: {COPY: 1, MOVE: 2, ASK: 4, is_unique: action => [1, 2, 4].includes(action)}}},
        './enums.js': {MIME_TYPES: [], DndTargetInfo: {URI_LIST: 'text/uri-list'}},
        './fileUtils.js': {readAll: async () => new TextEncoder().encode('file:///Documents/a.txt\r\n')},
    });
    for (const [offered, preferred, expected] of [[1, 2, 1], [2, 1, 2], [3, 2, 2], [4, 1, 1]]) {
        const finishes = [];
        const info = await manageIconDrop({}, {
            get_actions: () => offered, read_async_promise: async () => [{}, 'text/uri-list'],
            finish: action => finishes.push(action),
        }, null, preferred);
        assert.equal(info.action, expected);
        // The D-Bus operation owns source removal; the drag source must not delete it early.
        assert.deepEqual(finishes, [1]);
    }
});

test('leaving a drop target cancels its preload and prevents late status updates', async () => {
    const f = await fixture();
    let complete;
    const io = new Promise(resolve => { complete = resolve; });
    const statuses = [];
    const owner = {connectSignal: (target, name, fn) => target.connect(name, fn), _dropCancellables: new Set()};
    const {setDropActions} = await f.load('app/dndClipboardUtils.js', {
        'gi://GLib': {default: f.GLib}, 'gi://Gio': {default: {Cancellable}},
        'gi://Gdk?version=4.0': {default: {DragAction: {COPY: 1, MOVE: 2}}},
        './enums.js': {DndTargetInfo: {URI_LIST: 'text/uri-list'}},
        './fileUtils.js': {readAll: async () => new Uint8Array()},
    });
    const target = new Signals();
    const preferred = setDropActions(owner, target, () => null);
    target.emit('drag-enter', {read_async_promise: () => io, status: (...args) => statuses.push(args)});
    const token = [...owner._dropCancellables][0];
    target.emit('drag-leave');
    complete([{}, 'text/uri-list']);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(token.is_cancelled(), true);
    assert.equal(owner._dropCancellables.size, 0);
    assert.equal(preferred(), 1);
    assert.deepEqual(statuses, []);
});

test('cancelled drop IO is closed and finishes unsuccessfully without starting a file operation', async () => {
    const f = await fixture();
    const token = new Cancellable();
    let complete;
    let closed = 0;
    let usedToken;
    const stream = {
        read_bytes_async(_size, _priority, cancellable, callback) { usedToken = cancellable; complete = callback; },
        read_bytes_finish(result) { throw result.error; },
        close() { closed++; },
    };
    const {readAll} = await f.load('app/fileUtils.js', {'gi://GLib': {default: f.GLib}});
    const {manageIconDrop} = await f.load('app/dndClipboardUtils.js', {
        'gi://GLib': {default: f.GLib},
        'gi://Gdk?version=4.0': {default: {DragAction: {is_unique: () => true, COPY: 1}}},
        './fileUtils.js': {readAll}, './enums.js': {MIME_TYPES: []},
    });
    const finishes = [];
    const drop = {
        get_actions: () => 1,
        read_async_promise: async (_types, _priority, cancellable) => {
            assert.equal(cancellable, token); return [stream, 'text/uri-list'];
        },
        finish: action => finishes.push(action),
    };
    const pending = manageIconDrop({}, drop, token);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(usedToken, token);
    token.cancel();
    complete(stream, {error: new Error('cancelled')});
    assert.equal(await pending, null);
    assert.equal(closed, 1);
    assert.deepEqual(finishes, [0]);
});


test('removing an icon disconnects destruction handlers before removing its widget', async () => {
    const f = await iconLifecycleFixture();
    const widget = new Signals();
    f.item.container = widget;
    f.item.connectSignal(widget, 'destroy', () => f.item._onDestroy());
    f.item._grid = {removeItem(item) {
        assert.equal(item.container, widget, 'widget is available until it is detached');
        assert.equal(widget.signals.size, 0, 'removal cannot re-enter destruction');
        widget.emit('destroy');
    }};
    f.item.removeFromGrid(true);
    assert.equal(f.item.container, null);
});

test('manager clears visible and stacked references before destroying each icon once', async () => {
    const f = await fixture();
    const {DesktopManager} = await f.load('app/desktopManager.js', {});
    const manager = Object.create(DesktopManager.prototype);
    const destroyed = [];
    const item = id => ({removeFromGrid(destroy) {
        assert.equal(manager._fileList.length, 0);
        assert.equal(manager._allFileList, null);
        assert.equal(destroy, true);
        destroyed.push(id);
    }});
    const visible = item('visible');
    const hidden = item('stacked');
    manager._fileList = [visible];
    manager._allFileList = [visible, hidden];
    manager._removeAllFilesFromGrids();
    assert.deepEqual(destroyed, ['visible', 'stacked']);
});


async function applicationDiscoveryFixture(installations = {}) {
    const f = await fixture();
    const operations = [];
    const ioError = code => Object.assign(new Error(code), {matches: (_domain, match) => match === code});
    const manifest = {interface_version: 2, application_id: 'com.stevenjaycohen.deskspace', entry_point: 'app/deskspace.js'};
    const Gio = {
        FileType: {REGULAR: 1}, FileQueryInfoFlags: {NONE: 0}, IOErrorEnum: {NOT_FOUND: 1, CANCELLED: 2},
        File: {new_for_path(path) {
            const root = path.replace(/\/(backend\.json|app\/deskspace\.js)$/, '');
            const data = installations[root];
            return {
                get_path: () => path,
                load_contents_async(token, callback) {
                    operations.push({path, token});
                    queueMicrotask(() => callback(this, {token}));
                },
                load_contents_finish({token}) {
                    if (token.is_cancelled()) throw ioError(2);
                    if (!data) throw ioError(1);
                    const contents = data.raw ?? JSON.stringify({...manifest, ...data.manifest});
                    return [true, new TextEncoder().encode(contents)];
                },
                query_info_async(_attributes, _flags, _priority, token, callback) {
                    operations.push({path, token});
                    queueMicrotask(() => callback(this, {token}));
                },
                query_info_finish({token}) {
                    if (token.is_cancelled()) throw ioError(2);
                    if (!data || data.missingExecutable) throw ioError(1);
                    return {get_file_type: () => data?.directory ? 2 : 1, get_attribute_boolean: () => data.executable !== false};
                },
            };
        }},
    };
    const {findDesktopApplication} = await f.load('desktopApplication.js', {
        'gi://Gio': {default: Gio},
        'gi://GLib': {default: {PRIORITY_DEFAULT: 0, build_filenamev: parts => parts.join('/'),
            get_user_data_dir: () => '/user/share', get_system_data_dirs: () => ['/system/share']}},
    });
    return {...f, findDesktopApplication, operations};
}

test('application discovery uses the bundled app even when standalone installations exist', async () => {
    const f = await applicationDiscoveryFixture({'/extension': {}, '/user/share/deskspace': {}, '/system/share/deskspace': {}});
    const token = new Cancellable();
    const application = await f.findDesktopApplication('/extension', token);
    assert.equal(application.codePath, '/extension/app');
    assert.deepEqual([...application.argv], ['/extension/app/deskspace.js', '-E', '-P',
        '/extension/app', '--extension-interface', '2']);
    assert.equal(f.operations.length, 2);
    assert.ok(f.operations.every(operation => operation.token === token && operation.path.startsWith('/extension/')));
});

test('a standalone application cannot substitute for a missing bundled app', async () => {
    const f = await applicationDiscoveryFixture({'/user/share/deskspace': {}, '/system/share/deskspace': {}});
    await assert.rejects(f.findDesktopApplication('/extension', new Cancellable()), /Reinstall the Deskspace extension/);
    assert.equal(f.operations.length, 1);
});

test('incompatible or unsafe bundled manifests stop discovery', async () => {
    for (const change of [{interface_version: 1}, {entry_point: '../../other.js'}, {application_id: 'other.app'}]) {
        const f = await applicationDiscoveryFixture({'/extension': {manifest: change}, '/system/share/deskspace': {}});
        await assert.rejects(f.findDesktopApplication('/extension', new Cancellable()), /incompatible/);
        assert.equal(f.operations.length, 1);
    }
});

test('missing, malformed, incomplete and non-executable bundles produce extension repair guidance', async () => {
    for (const installations of [{}, {'/extension': {raw: '{invalid'}},
        {'/extension': {missingExecutable: true}}, {'/extension': {executable: false}},
        {'/extension': {directory: true}}]) {
        const f = await applicationDiscoveryFixture(installations);
        await assert.rejects(f.findDesktopApplication('/extension', new Cancellable()), /Reinstall the Deskspace extension/);
    }
});

test('bundled application discovery respects cancellation', async () => {
    const f = await applicationDiscoveryFixture({'/extension': {}});
    const token = new Cancellable();
    token.cancel();
    await assert.rejects(f.findDesktopApplication('/extension', token));
});

test('dependency failure notifies once without launching or scheduling a restart', async () => {
    const f = await startupFixture(true);
    let launches = 0;
    f.extension._launchDesktopProcess = () => launches++;
    f.setDiscovery(async () => { throw new Error('Install the desktop application'); });
    f.extension.launchDesktop();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(launches, 0);
    assert.equal(f.notifications.length, 1);
    assert.match(f.notifications[0][1], /Install/);
    assert.equal(f.timers.size, 0);
});

test('cancelled dependency discovery cannot show a late notification after disable', async () => {
    const f = await startupFixture(true);
    let reject;
    f.setDiscovery(() => new Promise((_resolve, fail) => { reject = fail; }));
    f.extension.launchDesktop();
    f.extension.data.launchCancellable.cancel();
    reject(new Error('late failure'));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.notifications.length, 0);
});

test('successful startup selects Desktop before waiting for its map; restarts and Overview mode do not', async () => {
    for (const [pending, startOnDesktop] of [[true, true], [true, false], [false, true]]) {
        const f = await subprocessFixture();
        f.wrapper.destroy();
        f.GLib.get_monotonic_time = () => 1000000;
        f.GLib.get_home_dir = () => '/home/test';
        const extension = new f.ExtensionClass({});
        let activations = 0;
        f.workspaces[0].activate = () => activations++;
        extension.data.x11Manager = {holdDesktopWorkspace() {}, setWaylandClient() {}};
        extension.data.settings = {get_boolean: () => startOnDesktop};
        extension.data.startupViewPending = pending;
        extension._launchDesktopProcess({argv: ['/installed/app/deskspace.js', '-E']});
        assert.equal(activations, pending && startOnDesktop ? 1 : 0);
        extension.data.currentProcess.destroy();
    }
});

test('Wayland launch retains authenticated ownership and stops on interface/interpreter failures', async () => {
    for (const status of [78, 126, 127, 1]) {
        const f = await subprocessFixture(status);
        f.wrapper.destroy();
        f.GLib.get_monotonic_time = () => 1000000;
        f.GLib.get_home_dir = () => '/home/test';
        const extension = new f.ExtensionClass({});
        let client;
        extension.data.x11Manager = {holdDesktopWorkspace() {}, setWaylandClient(value) { client = value; }};
        extension._launchDesktopProcess({argv: ['/installed/app/deskspace.js', '-E']});
        if (status !== 1)
            assert.ok(client.query_window_belongs_to({}), 'ownership uses the launched Meta.WaylandClient');
        f.completeWait();
        assert.equal(client, null);
        assert.equal(extension.data.currentProcess, null);
        assert.equal(f.timers.size, 0, 'incompatibility must not start a restart loop');
        assert.equal(f.notifications.length, 1);
        while (f.reads.length) f.completeRead(null);
    }
});


test('a spawn failure releases the launcher and reports the dependency instead of retrying', async () => {
    const f = await subprocessFixture();
    f.wrapper.destroy();
    f.GLib.get_monotonic_time = () => 1000000;
    f.GLib.get_home_dir = () => '/home/test';
    f.setSpawnError(new Error('invalid executable'));
    const extension = new f.ExtensionClass({});
    extension.data.x11Manager = {holdDesktopWorkspace() {}, setWaylandClient() {}};
    extension._launchDesktopProcess({argv: ['/broken/app/deskspace.js', '-E']});
    assert.equal(extension.data.currentProcess, null);
    assert.equal(f.notifications.length, 1);
    assert.equal(f.timers.size, 0);
    f.completeWait();
    while (f.reads.length) f.completeRead(null);
});


test('VisibleArea uses the Shell event emitter and still aggregates and removes reservations', async () => {
    const f = await fixture();
    const {VisibleArea} = await f.load('visibleArea.js', {
        'resource:///org/gnome/shell/misc/signals.js': {EventEmitter: Signals},
        'resource:///org/gnome/shell/ui/main.js': f.Main,
        'gi://GLib': {default: f.GLib},
    });
    const area = new VisibleArea();
    assert.ok(area instanceof Signals);
    let updates = 0;
    area.connect('updated-usable-area', source => { assert.equal(source, area); updates++; });
    area.setMarginsForExtension('one', {0: {top: 10, bottom: 0, left: 0, right: 20}});
    area.setMarginsForExtension('two', {0: {top: 5, bottom: 3, left: 4, right: 30}});
    assert.equal(f.timers.size, 1);
    f.flush();
    assert.equal(updates, 1);
    assert.equal(area._usableAreas[0].top, 10);
    assert.equal(area._usableAreas[0].right, 30);
    area.setMarginsForExtension('two', null);
    f.flush();
    assert.equal(area._usableAreas[0].right, 20);
    area.setMarginsForExtension('one', null);
    area.disable();
    assert.equal(f.timers.size, 0);
});

async function archiveImportFixture(available) {
    const f = await fixture();
    const metadata = [];
    const requested = [];
    const notifications = [];
    class Widget extends Signals {
        set_child() {} append() {} remove() {} show() {} present() {} hide() {}
    }
    const provider = {
        Filter: {NONE: 0}, format_last: () => 1, filter_last: () => 0,
        format_is_valid: format => format === 1, format_get_extension: () => 'zip',
        filter_is_valid: () => false,
    };
    const {AutoAr} = await f.load('app/autoAr.js', {
        'gi': {default: {require(name) {
            requested.push(name);
            if (!available) throw new Error('typelib unavailable');
            return provider;
        }}},
        'gi://GObject': {default: {Object: Signals, TYPE_INT: 'int', registerClass(meta, type) {
            metadata.push(meta); return type;
        }}},
        'gi://Gtk?version=4.0': {default: {
            Window: Widget, Box: Widget, ScrolledWindow: Widget, Viewport: Widget,
            Align: {CENTER: 0}, Orientation: {VERTICAL: 1}, PolicyType: {NEVER: 0, AUTOMATIC: 1},
            ApplicationInhibitFlags: {LOGOUT: 1, SUSPEND: 2},
        }},
    });
    const archive = new AutoAr({dbusManager: {doNotify: (...args) => notifications.push(args)},
        mainApp: {inhibit: () => 1, uninhibit() {}},
    });
    return {...f, archive, metadata, requested, notifications};
}

test('optional archive GI loading handles an absent namespace without breaking startup', async () => {
    const f = await archiveImportFixture(false);
    assert.deepEqual(f.requested, ['GnomeAutoar']);
    assert.equal(f.archive.checkAutoAr(), false);
    assert.equal(f.notifications.length, 1);
    assert.equal(f.archive.fileIsCompressed('file.zip'), false);
});

test('available archive namespace preserves format discovery and progress signal arguments', async () => {
    const f = await archiveImportFixture(true);
    assert.equal(f.archive.checkAutoAr(), true);
    assert.equal(f.archive.fileIsCompressed('file.zip'), true);
    assert.equal(f.archive.getFormatAndFilterForExtension('.zip').format, 1);
    const counts = [];
    const connection = f.archive.connect('progress-elements-changed', (source, count) => {
        assert.equal(source, f.archive); counts.push(count);
    });
    f.archive.addProgress({}, 'test');
    f.archive.removeProgress({});
    assert.deepEqual(counts, [1, 0]);
    f.archive.disconnect(connection);
    f.archive.emit('progress-elements-changed', 4);
    assert.deepEqual(counts, [1, 0]);
    assert.deepEqual([...f.metadata[0].Signals['progress-elements-changed'].param_types], ['int']);
    assert.equal(f.notifications.length, 0);
});

test('native app signal declarations retain D-Bus availability and proxy status behavior', async () => {
    const f = await fixture();
    const metadata = [];
    const {DBusManager, ProxyManager} = await f.load('app/dbusUtils.js', {
        'gi://GObject': {default: {Object: Signals, TYPE_BOOLEAN: 'bool', registerClass(meta, type) {
            metadata.push(meta); return type;
        }}},
        'gi://GLib': {default: f.GLib},
    }, '\nexport {DBusManager, ProxyManager};\n');
    const manager = Reflect.construct(Signals, [], DBusManager);
    manager._updateAllAvailabilities = () => {};
    const emitted = [];
    manager.connect('changed-availability-local', () => emitted.push('local'));
    manager.connect('changed-availability-system', () => emitted.push('system'));
    manager._emitChangedSignal(true);
    manager._emitChangedSignal(false);
    assert.equal(f.timers.size, 1);
    f.flush();
    assert.deepEqual(emitted, ['local', 'system']);
    manager.checkIsAvailable = () => false;
    const proxy = new ProxyManager(manager, 'service', '/path', 'interface', false, 'service');
    proxy._available = true;
    proxy._proxy = {};
    const changes = [];
    proxy.connect('changed-status', (source, value) => { assert.equal(source, proxy); changes.push(value); });
    manager.emit('changed-availability-local');
    assert.deepEqual(changes, [false]);
    assert.equal(proxy.proxyNoCheck, null);
    assert.deepEqual([...metadata[0].Signals['changed-status'].param_types], ['bool']);
});

test('uninstalled integration reference sends margins under its owner UUID and cleans up synchronously', async () => {
    const f = await fixture();
    const reservations = [];
    const extension = {state: 1, stateObj: {DesktopIconsUsableArea: {
        uuid: '130cbc66-235c-4bd6-8571-98d2d8bba5e2',
        setMarginsForExtension: (uuid, margins) => reservations.push({uuid, margins}),
    }}};
    f.Main.extensionManager.extensions.set('deskspace', extension);
    f.Main.extensionManager.getUuids = () => ['deskspace'];
    const {DesktopIconsUsableAreaClass} = await f.load('integration/desktopIconsIntegration.js', {
        'gi://GLib': {default: f.GLib},
        'resource:///org/gnome/shell/ui/main.js': f.Main,
        'resource:///org/gnome/shell/extensions/extension.js': {Extension: {lookupByURL: () => ({uuid: 'owner@test'})}},
        'resource:///org/gnome/shell/misc/extensionUtils.js': {ExtensionState: {ACTIVE: 1}},
    });
    const helper = new DesktopIconsUsableAreaClass();
    helper.setMargins(-1, 0, 0, 0, 48);
    f.flush();
    assert.equal(reservations.at(-1).uuid, 'owner@test');
    assert.equal(reservations.at(-1).margins[-1].right, 48);
    helper.setMargins(0, 10, 0, 0, 0);
    assert.equal(f.timers.size, 1);
    helper.destroy();
    assert.equal(reservations.at(-1).margins, null);
    assert.equal(f.timers.size, 0, 'destroy must not schedule a delayed cleanup');
    assert.equal(f.Main.extensionManager.signals.size, 0);
});


async function preferencesFixture(discover = async () => ({codePath: '/installed/app'})) {
    const f = await fixture();
    class Widget extends Signals {
        constructor(properties = {}) { super(); Object.assign(this, properties); this.children = []; }
        append(child) { this.children.push(child); }
        add(child) { this.append(child); }
        remove(child) { this.children.splice(this.children.indexOf(child), 1); }
        set_label(value) { this.label = value; }
        set_title(value) { this.title = value; }
        set_default_size(width, height) { this.size = [width, height]; }
    }
    const desktopSettings = {};
    const frames = [];
    const schemaLookups = [];
    const {default: Preferences} = await f.load('prefs.js', {
        'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js': {
            ExtensionPreferences: class { getSettings() { return desktopSettings; } },
        },
        'gi://Gtk?version=4.0': {default: {Box: Widget, Label: Widget, Orientation: {VERTICAL: 1}}},
        'gi://Adw': {default: {PreferencesPage: Widget, PreferencesGroup: Widget}},
        'gi://GLib': {default: {build_filenamev: parts => parts.join('/')}},
        'gettext': {default: {bindtextdomain() {}}},
        'gi://Gio': {default: {Cancellable,
            File: {new_for_path: path => ({get_uri: () => 'file://' + path})},
            SettingsSchemaSource: {get_default: () => ({lookup(id) { schemaLookups.push(id); return {id}; }})},
            Settings: class {constructor(options) { this.schema = options.settings_schema.id; }},
        }},
        './desktopApplication.js': {findDesktopApplication: (_path, token) => discover(token)},
    }, '', {
        'file:///installed/app/prefswindow.js': {preferencesFrame(...settings) {frames.push(settings); return {kind: 'settings-frame'};}},
        'file:///installed/app/enums.js': {SCHEMA_GTK: 'gtk-settings', SCHEMA_NAUTILUS: 'files-settings'},
    });
    const window = new Widget();
    const prefs = new Preferences();
    prefs.fillPreferencesWindow(window);
    const content = window.children[0].children[0].children[0];
    return {...f, window, prefs, content, frames, schemaLookups, desktopSettings};
}

test('GNOME preferences loads the shared two-column settings without a desktop process', async () => {
    const f = await preferencesFixture();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.window.title, 'Deskspace Settings');
    assert.equal(f.frames.length, 1);
    assert.equal(f.frames[0][0], f.desktopSettings);
    assert.equal(f.frames[0][1].schema, 'files-settings');
    assert.equal(f.frames[0][2].schema, 'gtk-settings');
    assert.equal(f.content.children[0].kind, 'settings-frame');
});

test('GNOME preferences shows an actionable dependency error instead of closing an empty window', async () => {
    const f = await preferencesFixture(async () => {throw new Error('Install the desktop application');});
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.frames.length, 0);
    assert.match(f.content.children[0].label, /Install the desktop application/);
});

test('closing preferences cancels discovery and prevents late UI construction', async () => {
    let resolve;
    let token;
    const f = await preferencesFixture(cancellable => {
        token = cancellable; return new Promise(ready => {resolve = ready;});
    });
    f.window.emit('destroy');
    resolve({codePath: '/installed/app'});
    await new Promise(ready => setImmediate(ready));
    assert.equal(token.is_cancelled(), true);
    assert.equal(f.frames.length, 0);
});

async function identityWaitFixture() {
    const f = await startupFixture(true);
    let registered = false;
    const appSystem = Object.assign(new Signals(), {lookup_app(id) {
        assert.equal(id, 'com.stevenjaycohen.deskspace.desktop');
        return registered ? {} : null;
    }});
    const token = Object.assign(new Signals(), {
        cancelled: false,
        is_cancelled() { return this.cancelled; },
        cancel() { this.cancelled = true; this.emit('cancelled'); },
    });
    return {...f, appSystem, token, register() { registered = true; appSystem.emit('installed-changed'); }};
}

test('GTK startup waits for the application cache rather than just the descriptor copy', async () => {
    const f = await identityWaitFixture();
    let ready = false;
    const waiting = f.waitForDesktopIdentity(f.appSystem, f.token).then(() => { ready = true; });
    f.appSystem.emit('installed-changed');
    await Promise.resolve();
    assert.equal(ready, false, 'unrelated application changes cannot permit a launch');
    f.register();
    await waiting;
    assert.equal(ready, true);
    assert.equal(f.appSystem.signals.size, 0);
    assert.equal(f.token.signals.size, 0);
    assert.equal(f.timers.size, 0);
});

test('disable and registration timeout release all identity wait handlers', async () => {
    for (const cancel of [true, false]) {
        const f = await identityWaitFixture();
        const waiting = f.waitForDesktopIdentity(f.appSystem, f.token);
        const rejected = assert.rejects(waiting, cancel ? /cancelled/ : /could not register/);
        if (cancel) f.token.cancel();
        else f.flush();
        await rejected;
        assert.equal(f.appSystem.signals.size, 0);
        assert.equal(f.token.signals.size, 0);
        assert.equal(f.timers.size, 0);
        f.register();
    }
});

test('an already registered identity needs no handlers or timers', async () => {
    const f = await identityWaitFixture();
    f.register();
    await f.waitForDesktopIdentity(f.appSystem, f.token);
    assert.equal(f.appSystem.signals.size, 0);
    assert.equal(f.token.signals.size, 0);
    assert.equal(f.timers.size, 0);
});

async function fileOperationFixture() {
    const f = await fixture();
    class WaylandToplevel {}
    WaylandToplevel.$gtype = {};
    const {RemoteFileOperationsManager} = await f.load('app/dbusUtils.js', {
        'gi://GObject': {default: {Object: Signals, TYPE_BOOLEAN: 'bool', registerClass: (_meta, type) => type}},
        'gi://GLib': {default: {...f.GLib, Variant: class { constructor(type, value) { this.type = type; this.value = value; } }}},
        'gi://Gdk?version=4.0': {default: {CURRENT_TIME: 0}},
        'gi://GdkWayland': {default: {WaylandToplevel}},
    }, '\nexport {RemoteFileOperationsManager};');
    const target = {proxy: {}};
    const manager = new RemoteFileOperationsManager({get_active_window: () => null}, target, null, null, null);
    return {...f, manager, target, WaylandToplevel};
}

test('all modern file operations await platform data and hold it until D-Bus completes', async () => {
    const operations = [
        ['MoveURIsRemote', [['file:///source'], 'file:///target']],
        ['CopyURIsRemote', [['file:///source'], 'file:///target']],
        ['RenameURIRemote', ['file:///source', 'new-name']],
        ['TrashURIsRemote', [['file:///source']]],
        ['DeleteURIsRemote', [['file:///source']]],
        ['EmptyTrashRemote', [true]], ['UndoRemote', []], ['RedoRemote', []],
    ];
    for (const [method, args] of operations) {
        const f = await fileOperationFixture();
        let provideData;
        let finishCall;
        let calls = 0;
        const events = [];
        const data = {'parent-handle': 'wayland:test', timestamp: 123};
        f.manager.platformData = () => new Promise(resolve => { provideData = resolve; });
        f.target.proxy[method] = (...parameters) => {
            calls++;
            assert.deepEqual(parameters.slice(0, -2), args);
            assert.equal(parameters.at(-2), data);
            finishCall = parameters.at(-1);
        };
        f.manager[method](...args, (result, error) => {
            assert.equal(result, 'done'); assert.equal(error, null); events.push('callback');
        });
        assert.equal(calls, 0);
        provideData({data, freePlatformData() { events.push('release'); }});
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(calls, 1);
        assert.deepEqual(events, []);
        finishCall('done', null);
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(events, ['release', 'callback']);
    }
});

test('D-Bus errors and synchronous proxy failures release the parent handle exactly once', async () => {
    for (const synchronous of [true, false]) {
        const f = await fileOperationFixture();
        const failure = new Error('operation failed');
        let released = 0;
        let callbacks = 0;
        f.manager.platformData = async () => ({data: {}, freePlatformData() { released++; }});
        f.target.proxy.RenameURIRemote = (...args) => {
            if (synchronous) throw failure;
            args.at(-1)(null, failure);
        };
        await f.manager.RenameURIRemote('file:///source', 'new-name', (_result, error) => {
            callbacks++; assert.equal(error, failure); assert.equal(released, 1);
        });
        assert.equal(released, 1);
        assert.equal(callbacks, 1);
    }
});

test('platform data works with no active window and only releases successful Wayland exports', async () => {
    const f = await fileOperationFixture();
    const unparented = await f.manager.platformData();
    assert.equal(unparented.data['parent-handle'].value, '');
    unparented.freePlatformData();
    for (const exported of [true, false]) {
        let released = 0;
        const surface = new f.WaylandToplevel();
        surface.export_handle = callback => {
            if (exported) queueMicrotask(() => callback(surface, 'handle'));
            return exported;
        };
        surface.unexport_handle = () => released++;
        f.manager._mainApp = {get_active_window: () => ({get_surface: () => surface})};
        const data = await f.manager.platformData();
        assert.equal(data.data['parent-handle'].value, exported ? 'wayland:handle' : '');
        data.freePlatformData();
        assert.equal(released, exported ? 1 : 0);
    }
});

async function renamePopupFixture() {
    const f = await fixture();
    const {SignalManager} = await f.load('app/signalManager.js', {});
    class Widget extends Signals {
        constructor(properties = {}) { super(); Object.assign(this, properties); this.position = 0; }
        append() {} set_child() {} add_css_class() {} update_property() {} set_width_chars() {}
        set_default_widget() {} show() {} grab_focus_without_selecting() {} select_region() {}
        get_position() { return this.position; } set_position(value) { this.position = value; }
    }
    class Popover extends Widget {
        set_parent(parent) { assert.ok(!this.parent); this.parent = parent; }
        get_parent() { return this.parent; }
        unparent() { this.parent = null; this.emit('closed'); }
        set_autohide(value) { this.autohide = value; }
        popup() { this.visible = true; }
        popdown() { this.visible = false; this.emit('closed'); }
    }
    const {AskRenamePopup} = await f.load('app/askRenamePopup.js', {
        'gi://Gtk?version=4.0': {default: {Popover, Box: Widget, Entry: Widget, Button: Widget, Label: Widget,
            Align: {END: 1}, PositionType: {LEFT: 0, RIGHT: 1}, Orientation: {VERTICAL: 1},
            Justification: {CENTER: 0}, AccessibleProperty: {LABEL: 0}}},
        'gi://GLib': {default: {get_user_special_dir: () => '/desktop', UserDirectory: {DIRECTORY_DESKTOP: 0}}},
        'gi://Gio': {default: {File: {new_for_commandline_arg: () => ({query_exists: () => false})}}},
        './signalManager.js': {SignalManager},
        './desktopIconsUtil.js': {clamp: () => 30, getFileExtensionOffset: () => ({offset: 4})},
    });
    let closed = 0;
    let hidden = 0;
    const file = {container: new Widget(), fileName: 'file.txt', displayName: 'file.txt', relativeX: 0};
    const popup = new AskRenamePopup({showPopup() {}, hidePopup() { hidden++; }}, file, false, () => closed++);
    return {popup, Widget, closed: () => closed, hidden: () => hidden};
}

test('rename popup survives detachment and reattachment during icon redraw', async () => {
    const f = await renamePopupFixture();
    f.popup._textArea.text = 'edited-name.txt';
    f.popup._textArea.set_position(6);
    f.popup.updateFileItem(null);
    assert.equal(f.closed(), 0);
    assert.equal(f.popup._popover.get_parent(), null);
    const replacement = {container: new f.Widget(), fileName: 'file.txt'};
    f.popup.updateFileItem(replacement);
    assert.equal(f.popup._popover.get_parent(), replacement.container);
    assert.equal(f.popup._textArea.text, 'edited-name.txt');
    assert.equal(f.popup._textArea.get_position(), 6);
    assert.equal(f.popup._popover.autohide, true);
    assert.equal(f.popup._popover.visible, true);
    f.popup.closeWindow();
    assert.equal(f.closed(), 1);
    assert.equal(f.hidden(), 1);
    assert.equal(f.popup._popover.get_parent(), null);
});

test('a detached rename popup closes once when its file disappears', async () => {
    const f = await renamePopupFixture();
    f.popup.updateFileItem(null);
    f.popup.closeWindow();
    assert.equal(f.closed(), 1);
    assert.equal(f.hidden(), 1);
    assert.equal(f.popup._signal_list.length, 0);
});

async function registrationFixture(options = {}) {
    const f = await fixture();
    const directories = new Set(['/', '/data']);
    const operations = [];
    const pending = [];
    const errors = {NOT_FOUND: 1, EXISTS: 2, CANCELLED: 3, PERMISSION_DENIED: 4};
    const ioError = code => Object.assign(new Error(code), {
        matches: (_domain, value) => value === errors[code],
    });
    const file = path => ({
        get_path: () => path,
        get_parent: () => path === '/' ? null : file(path.slice(0, path.lastIndexOf('/')) || '/'),
        get_child: name => file(`${path}/${name}`),
        make_directory_with_parents() { throw new Error('Synchronous directory creation on the Shell thread'); },
        make_directory_async(_priority, token, callback) {
            operations.push({kind: 'mkdir', path, token});
            const complete = () => callback(this, {token});
            if (options.hold) pending.push(complete);
            else queueMicrotask(complete);
        },
        make_directory_finish({token}) {
            if (token.is_cancelled()) throw ioError('CANCELLED');
            if (options.directoryError) throw ioError(options.directoryError);
            if (directories.has(path)) throw ioError('EXISTS');
            const parent = path.slice(0, path.lastIndexOf('/')) || '/';
            if (!directories.has(parent)) throw ioError('NOT_FOUND');
            directories.add(path);
        },
        copy_async(target, flags, _priority, token, _progress, callback) {
            operations.push({kind: 'copy', path: target.get_path(), flags, token});
            queueMicrotask(() => callback(this, {token}));
        },
        copy_finish({token}) {
            if (token.is_cancelled()) throw ioError('CANCELLED');
            if (options.existingDescriptor) throw ioError('EXISTS');
            if (options.copyError) throw ioError(options.copyError);
        },
    });
    const {registerDesktopApplication} = await f.load('desktopApplication.js', {
        'gi://Gio': {default: {File: {new_for_path: file}, IOErrorEnum: errors, FileCopyFlags: {NONE: 0}}},
        'gi://GLib': {default: {PRIORITY_DEFAULT: 0, get_user_data_dir: () => '/data/deep/nested',
            build_filenamev: parts => parts.join('/')}},
    });
    return {registerDesktopApplication, directories, operations, pending};
}

test('registration yields while creating nested XDG directories, then copies exclusively', async () => {
    const f = await registrationFixture();
    const token = new Cancellable();
    const registration = f.registerDesktopApplication('/extension', token);
    registration.catch(() => {});
    assert.equal(f.operations.length, 1);
    assert.equal(f.operations[0].kind, 'mkdir');
    assert.equal(f.directories.has('/data/deep/nested/applications'), false);
    await registration;
    assert.equal(f.directories.has('/data/deep/nested/applications'), true);
    assert.equal(f.operations.at(-1).kind, 'copy');
    assert.equal(f.operations.at(-1).flags, 0, 'never overwrite a customized descriptor');
    assert.ok(f.operations.every(operation => operation.token === token));
});

test('cancelling a pending directory creation rejects registration without copying', async () => {
    const f = await registrationFixture({hold: true});
    const token = new Cancellable();
    const registration = f.registerDesktopApplication('/extension', token);
    const rejected = assert.rejects(registration, /CANCELLED/);
    token.cancel();
    assert.equal(f.pending.length, 1);
    f.pending.shift()();
    await rejected;
    assert.equal(f.operations.length, 1);
    assert.equal(f.pending.length, 0);
    assert.equal(f.directories.size, 2);
});

test('directory failures identify registration and do not attempt the descriptor copy', async () => {
    const f = await registrationFixture({directoryError: 'PERMISSION_DENIED'});
    await assert.rejects(f.registerDesktopApplication('/extension', new Cancellable()),
        /Cannot create Deskspace's application directory.*PERMISSION_DENIED/);
    assert.equal(f.operations.length, 1);
});

test('existing descriptors remain valid registration outcomes; copy errors reject once', async () => {
    const existing = await registrationFixture({existingDescriptor: true});
    await existing.registerDesktopApplication('/extension', new Cancellable());
    const denied = await registrationFixture({copyError: 'PERMISSION_DENIED'});
    await assert.rejects(denied.registerDesktopApplication('/extension', new Cancellable()),
        /Cannot register Deskspace's application identity.*PERMISSION_DENIED/);
    assert.equal(denied.operations.filter(operation => operation.kind === 'copy').length, 1);
});

test('a startup watchdog kill or clean exit before readiness reports failure without retrying', async () => {
    for (const watchdog of [true, false]) {
        const f = await subprocessFixture(0);
        f.wrapper.destroy();
        f.GLib.get_monotonic_time = () => 1000000;
        f.GLib.get_home_dir = () => '/home/test';
        const extension = new f.ExtensionClass({});
        let client;
        extension.data.x11Manager = {holdDesktopWorkspace() {}, setWaylandClient(value) { client = value; }};
        extension._launchDesktopProcess({argv: ['/installed/app/deskspace.js', '-E']});
        if (watchdog) {
            f.flush();
            assert.ok(f.signals.includes('force'));
            f.process.get_if_exited = () => false;
        }
        f.completeWait();
        assert.equal(extension.data.currentProcess, null);
        assert.equal(client, null);
        assert.equal(f.timers.size, 0, 'a failed startup must not run an endless launch loop');
        assert.equal(f.notifications.length, 1);
        assert.match(f.notifications[0][1], /before completing startup/);

        // A later enable/explicit launch can recover; normal post-startup exits
        // must still use the existing restart path.
        extension._launchDesktopProcess({argv: ['/installed/app/deskspace.js', '-E']});
        assert.ok(client.query_window_belongs_to({}));
        f.completeWait();
        assert.equal(f.timers.size, 1);
        assert.equal(f.notifications.length, 1);
        for (const id of [...f.timers.keys()]) f.GLib.source_remove(id);
        while (f.reads.length) f.completeRead(null);
    }
});

test('unexpected exits log status, runtime, readiness and the actual restart delay', async () => {
    for (const [uptime, delay] of [[2500000, 1], [500000, 1000]]) {
        const f = await subprocessFixture(23, true);
        f.wrapper.destroy();
        let now = 1000000;
        f.GLib.get_monotonic_time = () => now;
        f.GLib.get_home_dir = () => '/home/test';
        const extension = new f.ExtensionClass({});
        extension.data.settings = f.settings;
        extension.data.x11Manager = {holdDesktopWorkspace() {}, setWaylandClient() {}};
        extension._launchDesktopProcess({argv: ['/installed/app/deskspace.js', '-E']});
        assert.ok(extension.data.currentProcess.query_window_belongs_to({}));
        now += uptime;
        f.completeWait();
        assert.deepEqual(f.warnings, [
            `Deskspace: desktop process exited: exit status 23; uptime=${(uptime / 1000000).toFixed(3)}s; startupReady=true; restarting in ${delay}ms.`,
        ]);
        assert.equal(f.timers.size, 1);
        for (const id of [...f.timers.keys()]) f.GLib.source_remove(id);
        while (f.reads.length) f.completeRead(null);
    }
});

test('watchdog logs the timeout and terminating signal without promising a restart', async () => {
    const f = await subprocessFixture(0, true);
    f.wrapper.destroy();
    let now = 1000000;
    f.GLib.get_monotonic_time = () => now;
    f.GLib.get_home_dir = () => '/home/test';
    const extension = new f.ExtensionClass({});
    extension.data.settings = f.settings;
    extension.data.x11Manager = {holdDesktopWorkspace() {}, setWaylandClient() {}};
    extension._launchDesktopProcess({argv: ['/installed/app/deskspace.js', '-E']});
    f.flush();
    assert.match(f.warnings[0], /Deskspace: startup watchdog timed out after 6 seconds/);
    assert.ok(f.signals.includes('force'));
    f.process.get_if_exited = () => false;
    now += 6000000;
    f.completeWait();
    assert.equal(f.warnings.length, 2);
    assert.equal(f.warnings[1], 'Deskspace: desktop process exited: signal 9; uptime=6.000s; startupReady=false; automatic restart stopped.');
    assert.equal(f.timers.size, 0);
    assert.equal(f.notifications.length, 1);
    while (f.reads.length) f.completeRead(null);
});

test('lifecycle diagnostics stay off by default and respond to a runtime switch', async () => {
    for (const enabled of [false, true]) {
        const f = await subprocessFixture();
        f.wrapper.destroy();
        f.GLib.get_monotonic_time = () => 1000000;
        f.GLib.get_home_dir = () => '/home/test';
        const extension = new f.ExtensionClass({});
        extension.data.settings = f.settings;
        extension.data.x11Manager = {holdDesktopWorkspace() {}, setWaylandClient() {}};
        extension._launchDesktopProcess({argv: ['/installed/app/deskspace.js', '-E']});
        // Toggle after launch: neither message may use a cached setting.
        f.setLogging(enabled);
        f.flush();
        f.process.get_if_exited = () => false;
        f.completeWait();
        assert.equal(f.warnings.length, enabled ? 2 : 0);
        assert.equal(f.notifications.length, 1, 'startup errors remain visible with diagnostics off');
        assert.equal(f.timers.size, 0);
        while (f.reads.length) f.completeRead(null);
    }
});
