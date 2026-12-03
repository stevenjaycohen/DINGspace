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
            const exports = mocks[specifier] || {default: {}};
            return new vm.SyntheticModule(Object.keys(exports), function () {
                for (const [key, value] of Object.entries(exports)) this.setExport(key, value);
            }, {context});
        });
        await module.evaluate();
        return module.namespace;
    }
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
        constructor(title = 'Application', secondary = false, owned = true) {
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
    return {workspaces, manager, display, actors, timers, held, Window, load,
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
    });
    const settings = Object.assign(new Signals(), {
        values: {'maximize-windows-to-workspace': true, 'overview-on-empty-workspace': true,
            'window-attention-system-bell': false},
        get_boolean(key) { return this.values[key]; },
        set_boolean(key, value) { this.values[key] = value; this.emit(`changed::${key}`, key); },
        get_double(key) { return this.values[key]; },
        set_double(key, value) { this.values[key] = value; this.emit(`changed::${key}`, key); },
    });
    return {...f, ...behaviors, MaximizeWorkspaceBehavior, settings};
}

test('empty workspace overview is deferred, coalesced, and never shown over occupied workspace', async () => {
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


for (const primaryOnly of [true, false]) {
    test(`maximize and restore ordinary apps, including Files (primary only: ${primaryOnly})`, async () => {
        const f = await behaviorsFixture(0, primaryOnly);
        const companion = new f.Window('Editor');
        const browser = new f.Window('Files');
        browser.get_gtk_application_id = () => 'org.gnome.Nautilus';
        const behavior = new f.MaximizeWorkspaceBehavior();
        behavior.enable();
        f.flush();
        browser.maximized = 3;
        f.windowManager.emit('size-change', {meta_window: browser}, f.Meta.SizeChange.MAXIMIZE, {});
        f.windowManager.emit('size-changed', {meta_window: browser});
        assert.notEqual(browser.workspace, companion.workspace);
        browser.maximized = 0;
        f.windowManager.emit('size-change', {meta_window: browser}, f.Meta.SizeChange.UNMAXIMIZE, {});
        f.windowManager.emit('size-changed', {meta_window: browser});
        assert.equal(browser.workspace, companion.workspace);
        behavior.disable();
        assert.equal(f.windowManager.signals.size, 0);
        assert.equal(f.Main.overview.signals.size, 0);
        assert.equal(f.timers.size, 0);
    });
}

test('fullscreen and restore regroup windows without reserving workspace 1', async () => {
    const f = await behaviorsFixture();
    const companion = new f.Window('Editor');
    const application = new f.Window('Browser');
    const behavior = new f.MaximizeWorkspaceBehavior();
    behavior.enable();
    f.flush();
    application.fullscreen = true;
    f.windowManager.emit('size-change', {meta_window: application}, f.Meta.SizeChange.FULLSCREEN, {});
    f.windowManager.emit('size-changed', {meta_window: application});
    assert.notEqual(application.workspace, companion.workspace);
    application.fullscreen = false;
    f.windowManager.emit('size-change', {meta_window: application}, f.Meta.SizeChange.UNFULLSCREEN, {});
    f.windowManager.emit('size-changed', {meta_window: application});
    assert.equal(application.workspace, companion.workspace);
    behavior.disable();
});

test('three preferences toggle independently and release all resources', async () => {
    const f = await behaviorsFixture();
    const controller = new f.WorkspaceBehaviors(f.settings);
    controller.enable();
    assert.equal(controller._components.length, 3);
    assert.equal(f.windowManager.signals.size, 6);
    f.settings.set_boolean('maximize-windows-to-workspace', false);
    assert.equal(f.windowManager.signals.size, 0);
    f.switchTo(1);
    f.flush();
    assert.equal(f.Main.overview.shown, 1);
    f.settings.set_boolean('overview-on-empty-workspace', false);
    f.Main.overview.visible = false;
    f.switchTo(2);
    f.flush();
    assert.equal(f.Main.overview.shown, 1);
    f.settings.set_boolean('maximize-windows-to-workspace', true);
    assert.equal(f.windowManager.signals.size, 6);
    f.settings.set_boolean('window-attention-system-bell', true);
    assert.equal(controller._components[2].running, true);
    controller.disable();
    for (const owner of [f.windowManager, f.Main.overview, f.display, f.stage,
        f.Main.layoutManager, f.Main.extensionManager, f.settings])
        assert.equal(owner.signals.size, 0);
    assert.equal(f.timers.size, 0);
    controller.enable();
    assert.equal(f.windowManager.signals.size, 6);
    controller.disable();
    assert.equal(f.timers.size, 0);
});

test('standalone extensions take precedence for all three behaviors', async () => {
    const f = await behaviorsFixture();
    f.settings.values['window-attention-system-bell'] = true;
    const controller = new f.WorkspaceBehaviors(f.settings);
    for (const component of controller._components)
        f.Main.extensionManager.extensions.set(component.uuid, {uuid: component.uuid, state: 1});
    controller.enable();
    assert.ok(controller._components.every(component => !component.running));
    for (const component of controller._components) {
        const extension = {uuid: component.uuid, state: 2};
        f.Main.extensionManager.extensions.set(extension.uuid, extension);
        f.Main.extensionManager.emit('extension-state-changed', extension);
        assert.equal(component.running, true);
        extension.state = 8;
        f.Main.extensionManager.emit('extension-state-changed', extension);
        assert.equal(component.running, false);
    }
    controller.disable();
    assert.equal(f.timers.size, 0);
});

test('disable during Shell startup removes its deferred activation', async () => {
    const f = await behaviorsFixture();
    f.Main.layoutManager._startingUp = true;
    const controller = new f.WorkspaceBehaviors(f.settings);
    controller.enable();
    assert.ok(controller._components.every(component => !component.running));
    assert.equal(f.Main.layoutManager.signals.size, 1);
    controller.disable();
    f.Main.layoutManager._startingUp = false;
    f.Main.layoutManager.emit('startup-complete');
    assert.equal(f.Main.layoutManager.signals.size, 0);
    assert.equal(f.windowManager.signals.size, 0);
    assert.equal(f.timers.size, 0);
});

test('preferences expose exactly the three independent schema switches', async () => {
    const f = await fixture();
    const rows = [];
    const bound = [];
    class Container { add() {} }
    const settings = {bind(...args) { bound.push(args); }};
    const {default: Preferences} = await f.load('prefs.js', {
        'gi://Adw': {default: {PreferencesPage: Container, PreferencesGroup: Container,
            SwitchRow: class {constructor(options) {rows.push(options);}}}},
        'gi://Gio': {default: {SettingsBindFlags: {DEFAULT: 0}}},
        'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js': {
            ExtensionPreferences: class {getSettings() {return settings;}}},
    });
    new Preferences().fillPreferencesWindow(new Container());
    assert.equal(rows.length, 3);
    assert.deepEqual(bound.map(args => args[0]), [
        'maximize-windows-to-workspace', 'overview-on-empty-workspace', 'window-attention-system-bell']);
    assert.ok(bound.every(args => args[2] === 'active'));
});

async function separatedCloseFixture(primaryOnly = true) {
    const f = await behaviorsFixture(0, primaryOnly);
    const companion = new f.Window('Editor');
    const application = new f.Window('Browser');
    const controller = new f.WorkspaceBehaviors(f.settings);
    controller.enable();
    f.flush();
    application.maximized = 3;
    f.windowManager.emit('size-change', {meta_window: application}, f.Meta.SizeChange.MAXIMIZE, {});
    f.windowManager.emit('size-changed', {meta_window: application});
    assert.notEqual(application.workspace, companion.workspace);
    return {...f, controller, application, companion,
        close(window = application) {
            f.windowManager.emit('destroy', {meta_window: window});
            f.actors.splice(f.actors.findIndex(actor => actor.get_meta_window() === window), 1);
            f.display.emit('window-left-monitor', 0, window);
        }};
}

for (const primaryOnly of [true, false]) {
    test(`closing a separated maximized window regroups before Overview (primary only: ${primaryOnly})`, async () => {
        const f = await separatedCloseFixture(primaryOnly);
        const trailing = f.workspaces.at(-1);
        const count = f.workspaces.length;
        f.close();
        assert.equal(f.manager.active, f.companion.workspace);
        assert.equal(f.Main.overview.shown, 0, 'Overview waits until after close handling');
        f.flush();
        assert.equal(f.Main.overview.shown, 1, 'the ordinary window-left signal must not lose the close request');
        assert.equal(f.workspaces.at(-1), trailing);
        assert.equal(f.workspaces.length, count, 'GNOME retains responsibility for workspace removal');
        f.controller.disable();
        assert.equal(f.timers.size, 0);
    });
}

test('closing a background separated window does not regroup or open Overview', async () => {
    const f = await separatedCloseFixture();
    f.manager.active = f.companion.workspace;
    const reorders = f.manager.reorders;
    f.close();
    f.flush();
    assert.equal(f.manager.reorders, reorders);
    assert.equal(f.Main.overview.shown, 0);
    f.controller.disable();
});

test('closing a restored window does not invoke the maximized close behavior', async () => {
    const f = await separatedCloseFixture();
    f.application.maximized = 0;
    f.windowManager.emit('size-change', {meta_window: f.application}, f.Meta.SizeChange.UNMAXIMIZE, {});
    f.windowManager.emit('size-changed', {meta_window: f.application});
    const reorders = f.manager.reorders;
    f.close();
    f.flush();
    assert.equal(f.manager.reorders, reorders);
    assert.equal(f.Main.overview.shown, 0);
    f.controller.disable();
});

test('maximized windows not separated by Flowspace retain ordinary close behavior', async () => {
    const f = await behaviorsFixture();
    const remaining = new f.Window('Editor');
    const application = new f.Window('Browser');
    application.maximized = 3;
    const controller = new f.WorkspaceBehaviors(f.settings);
    controller.enable();
    f.flush();
    f.windowManager.emit('destroy', {meta_window: application});
    f.actors.splice(f.actors.findIndex(actor => actor.get_meta_window() === application), 1);
    f.display.emit('window-left-monitor', 0, application);
    f.flush();
    assert.equal(f.manager.active, remaining.workspace);
    assert.equal(f.manager.reorders, 0);
    assert.equal(f.Main.overview.shown, 0);
    controller.disable();
});

test('the final separated window opens Overview without inventing or deleting workspaces', async () => {
    const f = await separatedCloseFixture();
    f.actors.splice(f.actors.findIndex(actor => actor.get_meta_window() === f.companion), 1);
    const workspaces = [...f.workspaces];
    f.close();
    f.flush();
    assert.equal(f.Main.overview.shown, 1);
    assert.deepEqual(f.workspaces, workspaces);
    f.controller.disable();
});

test('close Overview waits for a stage grab, then opens exactly once', async () => {
    const f = await separatedCloseFixture();
    f.stage.is_grabbed = true;
    f.close();
    f.flush();
    assert.equal(f.Main.overview.shown, 0);
    assert.equal(f.stage.signals.size, 1);
    f.stage.is_grabbed = false;
    f.stage.emit('notify::is-grabbed');
    f.flush();
    assert.equal(f.Main.overview.shown, 1);
    assert.equal(f.stage.signals.size, 0);
    f.Main.overview.visible = false;
    f.display.emit('window-left-monitor');
    f.flush();
    assert.equal(f.Main.overview.shown, 1, 'a completed close request must not reopen Overview');
    f.controller.disable();
});

test('navigation to another occupied workspace cancels pending close Overview', async () => {
    const f = await separatedCloseFixture();
    const other = new f.Window('Terminal');
    other.workspace = f.workspaces.at(-1);
    f.stage.is_grabbed = true;
    f.close();
    f.flush();
    f.switchTo(other.workspace.index());
    f.flush();
    f.stage.is_grabbed = false;
    f.stage.emit('notify::is-grabbed');
    f.flush();
    assert.equal(f.Main.overview.shown, 0);
    f.controller.disable();
});

for (const key of ['maximize-windows-to-workspace', 'overview-on-empty-workspace']) {
    test(`disabling ${key} cancels a queued close Overview`, async () => {
        const f = await separatedCloseFixture();
        f.stage.is_grabbed = true;
        f.close();
        f.flush();
        f.settings.set_boolean(key, false);
        f.stage.is_grabbed = false;
        f.stage.emit('notify::is-grabbed');
        f.flush();
        assert.equal(f.Main.overview.shown, 0);
        f.controller.disable();
        assert.equal(f.stage.signals.size, 0);
        assert.equal(f.timers.size, 0);
    });
}

test('turning off empty-workspace Overview still allows close regrouping', async () => {
    const f = await separatedCloseFixture();
    f.settings.set_boolean('overview-on-empty-workspace', false);
    f.close();
    f.flush();
    assert.equal(f.manager.active, f.companion.workspace);
    assert.equal(f.Main.overview.shown, 0);
    f.controller.disable();
});

test('disabling Flowspace clears pending close Overview signals and timers', async () => {
    const f = await separatedCloseFixture();
    f.stage.is_grabbed = true;
    f.close();
    f.flush();
    f.controller.disable();
    f.stage.is_grabbed = false;
    f.stage.emit('notify::is-grabbed');
    f.flush();
    assert.equal(f.Main.overview.shown, 0);
    assert.equal(f.stage.signals.size, 0);
    assert.equal(f.timers.size, 0);
});

test('closing a fullscreen-only window retains the existing empty-workspace behavior', async () => {
    const f = await separatedCloseFixture();
    f.application.maximized = 0;
    f.application.fullscreen = true;
    const reorders = f.manager.reorders;
    f.close();
    f.flush();
    assert.equal(f.manager.reorders, reorders);
    assert.notEqual(f.manager.active, f.companion.workspace);
    assert.equal(f.Main.overview.shown, 1, 'the ordinary empty-workspace rule still applies');
    f.controller.disable();
});
