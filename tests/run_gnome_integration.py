#!/usr/bin/python3
# SPDX-License-Identifier: GPL-3.0-only
"""Run a bounded headless GNOME probe using private settings, D-Bus and Desktop."""
import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import resource
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import zipfile

sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parent.parent


@contextmanager
def private_runtime():
    runtime = Path(tempfile.mkdtemp(prefix='.dsr-', dir=REPO))
    try:
        yield runtime
    finally:
        # A document-portal FUSE mount can outlive its disposable D-Bus session.
        # Inspect mount metadata; never recurse into that mount during cleanup.
        try:
            mounted = any(line.split()[4].startswith(f'{runtime}/')
                          for line in Path('/proc/self/mountinfo').read_text().splitlines())
        except OSError:
            mounted = True
        if mounted:
            print(f'WARNING: preserved mounted test runtime: {runtime}', file=sys.stderr)
        else:
            shutil.rmtree(runtime)


def child(workspace):
    prefix = workspace / 'stage/deskspace'
    uuid = 'deskspace@stevenjaycohen.com'
    subprocess.run(['gsettings', 'set', 'org.gnome.shell', 'enabled-extensions', f"['{uuid}']"], check=True)
    subprocess.run(['gsettings', 'set', 'org.gnome.mutter', 'workspaces-only-on-primary',
                    os.environ['DESKSPACE_TEST_PRIMARY_ONLY']], check=True)
    for key, value in [('show-home', 'false'), ('show-trash', 'false'), ('show-volumes', 'false'),
                       ('show-network-volumes', 'false'), ('desktop-fade-in', 'true')]:
        subprocess.run(['gsettings', '--schemadir', str(prefix / f'share/gnome-shell/extensions/{uuid}/schemas'),
                        'set', 'org.gnome.shell.extensions.deskspace', key, value], check=True)
    if os.environ['DESKSPACE_TEST_CASE'] == 'startup-overview':
        subprocess.run(['gsettings', '--schemadir', str(prefix / f'share/gnome-shell/extensions/{uuid}/schemas'),
                        'set', 'org.gnome.shell.extensions.deskspace', 'start-on-desktop', 'false'], check=True)
    with (workspace / 'shell.log').open('w') as log:
        command = ['gnome-shell', '--wayland', '--headless', '--no-x11', '--force-animations',
                   '--wayland-display=ds-test', '--virtual-monitor=1600x1000']
        if os.environ['DESKSPACE_TEST_MONITORS'] == '2':
            command.append('--virtual-monitor=1280x800')
        shell = subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT)
        try:
            deadline = time.monotonic() + 45
            while shell.poll() is None and time.monotonic() < deadline and not (workspace / 'results.json').exists():
                time.sleep(0.2)
        finally:
            if shell.poll() is None:
                shell.terminate()
                try:
                    shell.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    shell.kill()
                    shell.wait()


def run(case, monitors, report, all_monitor_workspaces):
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    with tempfile.TemporaryDirectory(prefix='.deskspace-test-', dir=REPO) as directory, \
            private_runtime() as runtime:
        workspace = Path(directory)
        # Exercise the actual upload ZIP with no source-install descriptor or app.
        prefix = workspace / 'stage/deskspace'
        extension = prefix / 'share/gnome-shell/extensions/deskspace@stevenjaycohen.com'
        with zipfile.ZipFile(REPO / 'deskspace@stevenjaycohen.com.zip') as archive:
            archive.extractall(extension)
            for info in archive.infolist():
                (extension / info.filename).chmod((info.external_attr >> 16) & 0o777)
        subprocess.run(['glib-compile-schemas', str(extension / 'schemas')], check=True)
        if case.startswith('startup'):
            # Model a normal login after Deskspace has already registered its
            # descriptor. The full regression case covers fresh registration.
            applications = prefix / 'share/applications'
            applications.mkdir(parents=True)
            name = 'com.stevenjaycohen.deskspace.desktop'
            (applications / name).write_bytes((extension / name).read_bytes())
        entry = prefix / 'share/gnome-shell/extensions/deskspace@stevenjaycohen.com/extension.js'
        probe = (REPO / 'tests/gnomeIntegration.js').as_uri()
        if case.startswith('startup'):
            entry.write_text(entry.read_text() + f"\nimport * as startupProbe from '{probe}';\nstartupProbe.watchStartup(Deskspace);\nstartupProbe.run();\n")
        else:
            entry.write_text(entry.read_text() + f"\nimport('{probe}').then(probe => probe.run());\n")
        config = workspace / 'config'
        config.mkdir()
        directories = ['Desktop', 'Documents', 'Downloads', 'Music', 'Pictures', 'Videos', 'Templates', 'PublicShare']
        names = ['DESKTOP', 'DOCUMENTS', 'DOWNLOAD', 'MUSIC', 'PICTURES', 'VIDEOS', 'TEMPLATES', 'PUBLICSHARE']
        for name in directories:
            (workspace / name).mkdir()
        (config / 'user-dirs.dirs').write_text(''.join(
            f'XDG_{key}_DIR="{workspace / name}"\n' for key, name in zip(names, directories)))
        (workspace / 'Desktop/test-file.txt').write_text('Disposable Deskspace integration test.\n')
        if case == 'file-drag':
            (workspace / 'Documents/drag-in.txt').write_text('Incoming document drag test.\n')
            app_entry = extension / 'app/deskspace.js'
            instrumentation = """
const dragState = Gio.SimpleAction.new_stateful('integrationDragState', null, new GLib.Variant('s', '[]'));
globalThis.integrationDragEvents = [];
dragState.connect('activate', () => dragState.set_state(new GLib.Variant('s', JSON.stringify(
    {items: desktopManager._fileList.map(item => ({uri: item.uri, coordinates: item.getCoordinates().slice(0, 4)})), events: globalThis.integrationDragEvents}))));
dingApp.add_action(dragState);
"""
            app_entry.write_text(app_entry.read_text().replace('if (!errorFound)\n    dingApp.run(ARGV);', instrumentation + '\nif (!errorFound)\n    dingApp.run(ARGV);'))
            source = extension / 'app/desktopIconItem.js'
            source.write_text(source.read_text().replace('this._desktopManager.onDragBegin(this);',
                "globalThis.integrationDragEvents.push({event: 'begin', uri: this.uri}); this._desktopManager.onDragBegin(this);").replace("this.connectSignal(dragController, 'drag-end', () => {",
                "this.connectSignal(dragController, 'drag-end', (_source, drag, deleted) => { globalThis.integrationDragEvents.push({event: 'end', action: drag.get_selected_action(), deleted});"))
        test_script = workspace / 'window.js'
        test_script.write_text('''import Gtk from 'gi://Gtk?version=4.0';
const app = new Gtk.Application({application_id: 'com.stevenjaycohen.deskspace.IntegrationTest'});
app.connect('activate', () => {
    const window = new Gtk.ApplicationWindow({application: app, title: 'Deskspace integration window',
        default_width: 640, default_height: 480});
    window.present();
});
app.run([]);
''')
        if case == 'files-identity':
            applications = prefix / 'share/applications'
            applications.mkdir(parents=True, exist_ok=True)
            (applications / 'com.stevenjaycohen.deskspace.IntegrationTest.desktop').write_text(
                '[Desktop Entry]\nType=Application\nName=Deskspace integration test\n'
                f'Exec=gjs -m "{test_script}"\n'
                'StartupWMClass=com.stevenjaycohen.deskspace.IntegrationTest\nNoDisplay=true\n')
        env = dict(os.environ, GSETTINGS_BACKEND='keyfile', XDG_CONFIG_HOME=str(config),
                   XDG_DATA_HOME=str(prefix / 'share'), XDG_DATA_DIRS=f'{prefix}/share:/usr/local/share:/usr/share',
                   XDG_CACHE_HOME=str(workspace / 'cache'), XDG_STATE_HOME=str(workspace / 'state'),
                   XDG_RUNTIME_DIR=runtime, WAYLAND_DISPLAY='ds-test', LIBGL_ALWAYS_SOFTWARE='1',
                   DESKSPACE_TEST_RESULTS=str(workspace / 'results.json'), DESKSPACE_TEST_CASE=case,
                   DESKSPACE_TEST_MONITORS=str(monitors), DESKSPACE_TEST_DESKTOP=str(workspace / 'Desktop'),
                   DESKSPACE_TEST_PRIMARY_ONLY='false' if all_monitor_workspaces else 'true',
                   DESKSPACE_TEST_COMPONENT_SCRIPT=str(REPO / 'tests/gtkComponents.js'),
                   DESKSPACE_TEST_WINDOW_SCRIPT=str(test_script))
        env.pop('DISPLAY', None)
        with (workspace / 'session.log').open('w') as log:
            process = subprocess.Popen(['dbus-run-session', '--', sys.executable, '-B', str(Path(__file__).resolve()),
                                        '--child', str(workspace)], env=env, start_new_session=True,
                                       stdout=log, stderr=subprocess.STDOUT)
            try:
                process.wait(timeout=60)
            finally:
                # Stop only the process group created for this disposable session.
                # A log file avoids waiting for inherited service stdout pipes.
                try:
                    os.killpg(process.pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
                if process.poll() is None:
                    try:
                        process.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        os.killpg(process.pid, signal.SIGKILL)
                        process.wait()
        output = (workspace / 'session.log').read_text()
        results = json.loads((workspace / 'results.json').read_text()) if (workspace / 'results.json').exists() else {'checks': []}
        results['shellLog'] = (workspace / 'shell.log').read_text() if (workspace / 'shell.log').exists() else output
        results['sessionLog'] = output
        if report:
            report.write_text(json.dumps(results, indent=2) + '\n')
        for check in results.get('checks', []):
            print(f'{"PASS" if check["passed"] else "FAIL"}: {check["name"]}')
        if not results['checks']:
            print(results['shellLog'][-3000:])
        return bool(results['checks']) and all(check['passed'] for check in results['checks'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--child', type=Path)
    parser.add_argument('--case', choices=['reproduce', 'regression', 'files-identity', 'files-new-window-here', 'startup', 'startup-focus', 'startup-overview', 'desktop-shortcuts', 'fade-toggle', 'file-drag'], default='regression')
    parser.add_argument('--monitors', type=int, choices=[1, 2], default=1)
    parser.add_argument('--report', type=Path)
    parser.add_argument('--all-monitor-workspaces', action='store_true')
    args = parser.parse_args()
    if args.child:
        child(args.child)
    else:
        sys.exit(0 if run(args.case, args.monitors, args.report, args.all_monitor_workspaces) else 1)
