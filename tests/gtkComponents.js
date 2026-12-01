// SPDX-License-Identifier: GPL-3.0-only
// Runs only inside run_gnome_integration.py's disposable session.
import Gtk from 'gi://Gtk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const root = GLib.build_filenamev([GLib.get_user_data_dir(),
    'gnome-shell/extensions/deskspace@stevenjaycohen.com']);
const appModule = name => Gio.File.new_for_path(GLib.build_filenamev([root, 'app', name])).get_uri();
const DBus = await import(appModule('dbusUtils.js'));
const Prefs = await import(appModule('prefswindow.js'));
const Ask = await import(appModule('askRenamePopup.js'));
const checks = [];
const check = (name, passed, detail = '') => checks.push({name, passed: Boolean(passed), detail});
const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));

async function waitFor(predicate) {
    const end = GLib.get_monotonic_time() + 5000000;
    while (GLib.get_monotonic_time() < end) {
        if (predicate())
            return;
        await delay(50);
    }
    throw new Error('GTK component inspection timed out');
}

const app = new Gtk.Application({application_id: 'com.stevenjaycohen.deskspace.ComponentTest'});
app.connect('activate', () => {
    const window = new Gtk.ApplicationWindow({application: app, title: 'Deskspace component test',
        default_width: 980, default_height: 760});
    window.present();
    run(window).catch(error => check('GTK component probe completes', false, error.message)).finally(() => {
        const results = Gio.File.new_for_path(GLib.build_filenamev([
            GLib.path_get_dirname(GLib.getenv('DESKSPACE_TEST_RESULTS')), 'components.json']));
        results.replace_contents(new TextEncoder().encode(JSON.stringify(checks)), null, false,
            Gio.FileCreateFlags.NONE, null);
        app.quit();
    });
});

async function run(window) {
    const shared = id => {
        const schema = Gio.SettingsSchemaSource.get_default().lookup(id, true);
        return schema ? new Gio.Settings({settings_schema: schema}) : null;
    };
    const desktopSettings = Prefs.getSchema(root, 'org.gnome.shell.extensions.deskspace');
    const frame = Prefs.preferencesFrame(desktopSettings,
        shared('org.gnome.nautilus.preferences'), shared('org.gtk.Settings.FileChooser'));
    check('GTK preferences builds the shared two-column frame',
        frame.get_first_child() && frame.get_first_child().get_next_sibling() &&
        !frame.get_first_child().get_next_sibling().get_next_sibling());
    window.set_child(frame);
    const workspaceColumn = frame.get_first_child();
    let fadeSwitch;
    let hasSlider = false;
    for (let row = workspaceColumn.get_first_child(); row; row = row.get_next_sibling()) {
        if (row.get_first_child?.() instanceof Gtk.Label && row.get_first_child().get_label() === 'Deskspace Fade In')
            fadeSwitch = row.get_last_child();
        for (let child = row.get_first_child(); child; child = child.get_next_sibling())
            hasSlider ||= child instanceof Gtk.Scale;
    }
    check('Deskspace Fade In is a switch with no slider', fadeSwitch instanceof Gtk.Switch && !hasSlider);
    fadeSwitch.set_active(false);
    check('Fade In switch disables the setting', !desktopSettings.get_boolean('desktop-fade-in'));
    fadeSwitch.set_active(true);
    check('Fade In switch enables the setting', desktopSettings.get_boolean('desktop-fade-in'));
    DBus.init(app);
    await waitFor(() => DBus.NautilusFileOperations2.isAvailable);

    const platformData = DBus.RemoteFileOperations.platformData;
    let released = 0;
    DBus.RemoteFileOperations.platformData = async () => {
        const value = await platformData();
        return {data: value.data, freePlatformData() { value.freePlatformData(); released++; }};
    };
    for (const method of ['RenameURIRemote', 'CopyURIsRemote']) {
        const proxy = DBus.NautilusFileOperations2.proxy;
        const original = proxy[method];
        proxy[method] = function (...args) {
            const data = args.at(-2);
            check(`${method} receives resolved Wayland platform data`,
                data['parent-handle']?.get_string()[0].startsWith('wayland:') &&
                data.timestamp?.get_uint32() === 0);
            return original.apply(this, args);
        };
    }

    const desktop = Gio.File.new_for_path(GLib.getenv('DESKSPACE_TEST_DESKTOP'));
    const source = desktop.get_child('component-source.txt');
    source.replace_contents(new TextEncoder().encode('Disposable Deskspace component test.\n'), null,
        false, Gio.FileCreateFlags.NONE, null);
    const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL});
    window.set_child(box);
    const container = new Gtk.Box();
    box.append(container);
    await waitFor(() => container.get_realized());
    let closed = 0;
    const item = {container, file: source, fileName: source.get_basename(), displayName: source.get_basename(),
        relativeX: 0, isDirectory: false};
    const popup = new Ask.AskRenamePopup({showPopup() {}, hidePopup() {}}, item, false, () => closed++);
    popup._textArea.text = 'component-renamed.txt';
    popup._textArea.set_position(5);
    popup.updateFileItem(null);
    box.remove(container);
    const replacement = new Gtk.Box();
    box.append(replacement);
    await waitFor(() => replacement.get_realized());
    popup.updateFileItem({...item, container: replacement});
    check('rename popup survives icon redraw with its edit intact', closed === 0 &&
        popup._popover.get_parent() === replacement && popup._textArea.text === 'component-renamed.txt' &&
        popup._textArea.get_position() === 5);
    popup._do_rename();
    const renamed = desktop.get_child('component-renamed.txt');
    await waitFor(() => renamed.query_exists(null) && released === 1 && closed === 1);
    check('rename popup submits a real Nautilus rename and releases its parent handle',
        renamed.query_exists(null) && !source.query_exists(null) && released === 1 && closed === 1);

    const destination = desktop.get_child('component-copy-target');
    destination.make_directory(null);
    await new Promise((resolve, reject) => {
        DBus.RemoteFileOperations.CopyURIsRemote([renamed.get_uri()], destination.get_uri(), (_result, error) => {
            if (error)
                reject(error);
            else
                resolve();
        });
    });
    await waitFor(() => destination.get_child(renamed.get_basename()).query_exists(null));
    check('Nautilus copy completes and releases its parent handle', released === 2);
}

await app.runAsync([]);
