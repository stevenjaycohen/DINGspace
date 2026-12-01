# SPDX-License-Identifier: GPL-3.0-only
import importlib.util
import json
import os
import posixpath
import re
import shutil
import zipfile
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('deskspace_installer', REPO / 'packaging/installer.py')
installer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)


class InstallationTests(unittest.TestCase):
    def setUp(self):
        self.workspace = tempfile.TemporaryDirectory(prefix='.deskspace-test-installer-', dir=REPO)
        self.addCleanup(self.workspace.cleanup)
        self.root = Path(self.workspace.name)
        self.payload, self.prefix = self.root / 'payload', self.root / 'installed'
        self.xml = (REPO / 'schemas/org.gnome.shell.extensions.deskspace.gschema.xml').read_bytes()
        self.files = {
            installer.EXTENSION + 'backend.json': b'{"interface_version":1}',
            installer.EXTENSION + 'app/deskspace.js': b'#!/usr/bin/env -S gjs -m\n',
            installer.EXTENSION + 'metadata.json': b'{"uuid":"deskspace@stevenjaycohen.com"}',
            installer.EXTENSION + 'extension.js': b'// new frontend\n',
            installer.EXTENSION + 'schemas/org.gnome.shell.extensions.deskspace.gschema.xml': self.xml,
        }
        for name, data in self.files.items():
            self.write(self.payload, name, data)
        (self.payload / (installer.EXTENSION + 'app/deskspace.js')).chmod(0o755)

    @staticmethod
    def write(root, name, data):
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def manifest(self, components=None):
        return installer.payload_manifest(self.payload, components or ['extension'])

    def install(self, components=None):
        installer.install(self.payload, self.prefix, self.manifest(components))

    def snapshot(self):
        return {str(p.relative_to(self.prefix)): (p.read_bytes(), p.stat().st_mode, p.stat().st_mtime_ns)
                for p in self.prefix.rglob('*') if p.is_file()}

    def test_fresh_install_preserves_original_ding_and_settings_data(self):
        original = 'share/gnome-shell/extensions/ding@rastersoft.com/extension.js'
        self.write(self.prefix, original, b'original DING')
        self.write(self.prefix, 'config/dconf/user', b'existing preferences')
        self.install()
        self.assertEqual((self.prefix / original).read_bytes(), b'original DING')
        self.assertEqual((self.prefix / 'config/dconf/user').read_bytes(), b'existing preferences')
        self.assertTrue(os.access(self.prefix / (installer.EXTENSION + 'app/deskspace.js'), os.X_OK))
        self.assertTrue((self.prefix / (installer.EXTENSION + 'schemas/gschemas.compiled')).is_file())
        self.assertEqual(json.loads((self.prefix / installer.STATE).read_text())['files'], self.manifest()['files'])

    def test_modified_managed_file_aborts_before_any_changes(self):
        self.install()
        self.write(self.prefix, installer.EXTENSION + 'app/deskspace.js', b'my changes')
        before = self.snapshot()
        with self.assertRaisesRegex(ValueError, 'modified/unrecognized'):
            self.install()
        self.assertEqual(self.snapshot(), before)

    def test_obsolete_owned_file_is_removed_on_upgrade(self):
        name = installer.EXTENSION + 'obsolete.js'
        self.write(self.payload, name, b'previous Deskspace file')
        self.install()
        (self.payload / name).unlink()
        self.install()
        self.assertFalse((self.prefix / name).exists())

    def test_customized_application_descriptor_is_preserved(self):
        self.write(self.prefix, 'share/applications/com.stevenjaycohen.deskspace.desktop', b'customized identity')
        self.install()
        self.assertEqual((self.prefix / 'share/applications/com.stevenjaycohen.deskspace.desktop').read_bytes(), b'customized identity')
        self.assertNotIn('share/applications/com.stevenjaycohen.deskspace.desktop', json.loads((self.prefix / installer.STATE).read_text())['files'])

    def test_changed_payload_fails_integrity_before_writing(self):
        manifest = self.manifest()
        self.write(self.payload, installer.EXTENSION + 'backend.json', b'changed after hashing')
        with self.assertRaisesRegex(ValueError, 'integrity'):
            installer.install(self.payload, self.prefix, manifest)
        self.assertFalse(self.prefix.exists())

    def test_failed_schema_compile_restores_exact_prior_files_and_removes_new_files(self):
        self.install()
        before = self.snapshot()
        self.write(self.payload, installer.EXTENSION + 'backend.json', b'{"interface_version":2}')
        self.write(self.payload, installer.EXTENSION + 'new/deep/file.js', b'new file')
        with patch.object(installer.subprocess, 'run', side_effect=subprocess.CalledProcessError(1, 'glib-compile-schemas')):
            with self.assertRaises(subprocess.CalledProcessError):
                self.install()
        self.assertEqual(self.snapshot(), before)
        self.assertFalse((self.prefix / (installer.EXTENSION + 'new')).exists())

    def test_unrecognized_files_are_not_silently_removed(self):
        self.write(self.prefix, installer.EXTENSION + 'my-notes.txt', b'user work')
        with self.assertRaisesRegex(ValueError, 'modified/unrecognized'):
            self.install()
        self.assertEqual((self.prefix / (installer.EXTENSION + 'my-notes.txt')).read_bytes(), b'user work')

    def test_legacy_standalone_installation_is_left_untouched(self):
        old_app = 'share/deskspace/app/deskspace.js'
        self.write(self.prefix, old_app, b'old standalone application')
        old_extension = installer.EXTENSION + 'extension.js'
        self.write(self.prefix, old_extension, b'old frontend')
        old_files = {old_app: installer.digest(b'old standalone application'),
                     old_extension: installer.digest(b'old frontend')}
        state = json.dumps({'version': 1, 'files': old_files}).encode()
        self.write(self.prefix, installer.LEGACY_STATE, state)
        self.install()
        self.assertEqual((self.prefix / old_app).read_bytes(), b'old standalone application')
        self.assertEqual((self.prefix / installer.LEGACY_STATE).read_bytes(), state)
        self.assertEqual((self.prefix / old_extension).read_bytes(), self.files[old_extension])

    def test_symlinks_cannot_redirect_installation_writes(self):
        target = self.root / 'other'
        target.mkdir()
        self.prefix.mkdir()
        (self.prefix / 'share').symlink_to(target, target_is_directory=True)
        with self.assertRaisesRegex(ValueError, 'symlink'):
            self.install()
        self.assertEqual(list(target.iterdir()), [])

    def test_installation_leaves_running_extension_state_alone(self):
        with patch.dict(os.environ, {'XDG_DATA_HOME': str(self.prefix / 'share'), 'DBUS_SESSION_BUS_ADDRESS': 'test'}):
            original_run = subprocess.run
            def run(argv, *args, **kwargs):
                self.assertNotEqual(argv[0], 'gnome-extensions', 'installation must not query or change Shell extension state')
                return original_run(argv, *args, **kwargs)
            with patch.object(installer.subprocess, 'run', side_effect=run):
                self.install()
                self.write(self.payload, installer.EXTENSION + 'extension.js', b'updated shell code')
                self.install()
        self.assertEqual((self.prefix / (installer.EXTENSION + 'extension.js')).read_bytes(), b'updated shell code')

    def test_invalid_existing_manifest_is_not_overwritten(self):
        self.write(self.prefix, installer.STATE, b'{"version":2,"files":{}}')
        with self.assertRaisesRegex(ValueError, 'Unrecognized'):
            self.install()
        self.assertEqual((self.prefix / installer.STATE).read_bytes(), b'{"version":2,"files":{}}')


@unittest.skipUnless(shutil.which('gjs'), 'GJS is required for native Gio checks')
class ApplicationIdentityTests(unittest.TestCase):
    def test_registration_is_exclusive_and_cancellable(self):
        with tempfile.TemporaryDirectory(prefix='.deskspace-test-identity-', dir=REPO) as directory:
            root = Path(directory)
            script = root / 'identity.js'
            script.write_text(
                'import Gio from "gi://Gio";\n' +
                f'import {{registerDesktopApplication}} from {json.dumps((REPO / "desktopApplication.js").as_uri())};\n' +
                f'const root = {json.dumps(str(REPO))};\n' +
                "const starting = new Gio.Cancellable();\n" +
                "const pending = registerDesktopApplication(root, starting); starting.cancel();\n" +
                "let stopped = false; try { await pending; } catch { stopped = true; }\n" +
                "if (!stopped) throw new Error('Pending registration was not cancelled');\n" +
                "await registerDesktopApplication(root, new Gio.Cancellable());\n" +
                "await registerDesktopApplication(root, new Gio.Cancellable());\n" +
                "const token = new Gio.Cancellable(); token.cancel();\n" +
                "let cancelled = false;\n" +
                "try { await registerDesktopApplication(root, token); } catch { cancelled = true; }\n" +
                "if (!cancelled) throw new Error('Cancelled registration succeeded');\n")
            env = dict(os.environ, XDG_DATA_HOME=str(root / 'data/nested'))
            command = ['gjs', '-m', str(script)]
            result = subprocess.run(command, env=env, capture_output=True, text=True, timeout=10)
            self.assertEqual(result.returncode, 0, result.stderr)
            descriptor = root / 'data/nested/applications/com.stevenjaycohen.deskspace.desktop'
            self.assertEqual(descriptor.read_bytes(), (REPO / descriptor.name).read_bytes())
            customized = (REPO / descriptor.name).read_bytes().replace(b'Name=Deskspace', b'Name=My Deskspace')
            descriptor.write_bytes(customized)
            result = subprocess.run(command, env=env, capture_output=True, text=True, timeout=10)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(descriptor.read_bytes(), customized)

    def test_invalid_application_directory_reports_failure_without_replacing_user_files(self):
        with tempfile.TemporaryDirectory(prefix='.deskspace-test-identity-', dir=REPO) as directory:
            root = Path(directory)
            blocker = root / 'data'
            blocker.write_bytes(b'preserve this file')
            script = root / 'identity.js'
            script.write_text(
                'import Gio from "gi://Gio";\n' +
                f'import {{registerDesktopApplication}} from {json.dumps((REPO / "desktopApplication.js").as_uri())};\n' +
                f'const root = {json.dumps(str(REPO))};\n' +
                "let message = '';\n" +
                "try { await registerDesktopApplication(root, new Gio.Cancellable()); } catch (error) { message = error.message; }\n" +
                "if (!message.includes('application directory')) throw new Error('Missing registration diagnostic: ' + message);\n")
            result = subprocess.run(['gjs', '-m', str(script)], capture_output=True, text=True, timeout=10,
                                    env=dict(os.environ, XDG_DATA_HOME=str(blocker)))
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(blocker.read_bytes(), b'preserve this file')

    def test_bundled_discovery_reports_real_file_failures_and_recovers_after_repair(self):
        with tempfile.TemporaryDirectory(prefix='.deskspace-test-discovery-', dir=REPO) as directory:
            root = Path(directory)
            payload = root / 'extension'
            (payload / 'app').mkdir(parents=True)
            (payload / 'backend.json').write_bytes((REPO / 'backend.json').read_bytes())
            entry = payload / 'app/deskspace.js'
            entry.write_bytes(b'#!/usr/bin/env -S gjs -m\n')
            entry.chmod(0o755)
            script = root / 'discovery.js'
            script.write_text(
                'import Gio from "gi://Gio";\n' +
                f'import {{findDesktopApplication}} from {json.dumps((REPO / "desktopApplication.js").as_uri())};\n' +
                f'const root = {json.dumps(str(payload))};\n' +
                f'const valid = {json.dumps(json.loads((REPO / "backend.json").read_text()))};\n' +
                "const manifest = Gio.File.new_for_path(root + '/backend.json');\n" +
                "const entry = Gio.File.new_for_path(root + '/app/deskspace.js');\n" +
                "const token = new Gio.Cancellable();\n" +
                "const write = value => manifest.replace_contents(new TextEncoder().encode(JSON.stringify(value)), null, false, Gio.FileCreateFlags.NONE, null);\n" +
                "async function fails(pattern) {\n" +
                "  let message = ''; try { await findDesktopApplication(root, token); } catch (error) { message = error.message; }\n" +
                "  if (!pattern.test(message)) throw new Error('Unexpected discovery diagnostic: ' + message);\n" +
                "}\n" +
                "await findDesktopApplication(root, token);\n" +
                "manifest.delete(null); await fails(/manifest/);\n" +
                "write({...valid, interface_version: -1}); await fails(/incompatible/);\n" +
                "write(valid); entry.delete(null); await fails(/incomplete/);\n" +
                "entry.replace_contents(new TextEncoder().encode('// repaired'), null, false, Gio.FileCreateFlags.NONE, null);\n" +
                "entry.set_attribute_uint32('unix::mode', 0o644, Gio.FileQueryInfoFlags.NONE, null); await fails(/not executable/);\n" +
                "entry.set_attribute_uint32('unix::mode', 0o755, Gio.FileQueryInfoFlags.NONE, null);\n" +
                "const application = await findDesktopApplication(root, token);\n" +
                "if (application.argv[0] !== entry.get_path()) throw new Error('Selected an external application');\n")
            result = subprocess.run(['gjs', '-m', str(script)], capture_output=True, text=True, timeout=10)
            self.assertEqual(result.returncode, 0, result.stderr)


class ReleaseArchiveTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which('gnome-extensions') and shutil.which('gsettings'),
                         'GNOME extension installer and gsettings are required')
    def test_clean_zip_install_and_update_preserve_private_preferences(self):
        with tempfile.TemporaryDirectory(prefix='.deskspace-test-zip-', dir=REPO) as directory:
            root = Path(directory)
            env = dict(os.environ, XDG_DATA_HOME=str(root / 'data'), XDG_CONFIG_HOME=str(root / 'config'),
                       XDG_CACHE_HOME=str(root / 'cache'), GSETTINGS_BACKEND='keyfile')
            for name in ['DISPLAY', 'WAYLAND_DISPLAY', 'DBUS_SESSION_BUS_ADDRESS', 'GSETTINGS_SCHEMA_DIR']:
                env.pop(name, None)
            archive = REPO / f'{installer.UUID}.zip'
            extension = root / 'data/gnome-shell/extensions' / installer.UUID

            def run(command):
                result = subprocess.run(command, env=env, capture_output=True, text=True, timeout=15)
                self.assertEqual(result.returncode, 0, result.stderr)
                return result.stdout

            run(['gnome-extensions', 'install', str(archive)])
            self.assertTrue((extension / 'schemas/gschemas.compiled').is_file())
            self.assertEqual((extension / 'app/deskspace.js').stat().st_mode & 0o777, 0o755)
            self.assertFalse((root / 'data/deskspace').exists())
            settings = ['gsettings', '--schemadir', str(extension / 'schemas')]
            schema = 'org.gnome.shell.extensions.deskspace'
            run(settings + ['set', schema, 'desktop-fade-duration', '1.7'])
            run(settings + ['set', schema, 'desktop-fade-in', 'false'])
            run(settings + ['set', schema, 'start-on-desktop', 'false'])
            run(['gnome-extensions', 'install', '--force', str(archive)])
            self.assertEqual(float(run(settings + ['get', schema, 'desktop-fade-duration']).strip()), 1.7)
            self.assertEqual(run(settings + ['get', schema, 'desktop-fade-in']).strip(), 'false')
            self.assertEqual(run(settings + ['get', schema, 'start-on-desktop']).strip(), 'false')

    def test_finished_zip_contains_all_runtime_modules_resources_and_translations(self):
        with zipfile.ZipFile(REPO / f'{installer.UUID}.zip') as archive:
            self.assertIsNone(archive.testzip())
            names = set(archive.namelist())
            for path in (REPO / 'app').rglob('*'):
                if path.is_file() and path.name != 'meson.build':
                    self.assertIn(path.relative_to(REPO).as_posix(), names)
            for name in ['metadata.json', 'extension.js', 'prefs.js', 'desktopApplication.js',
                         'backendProtocol.js', 'backend.json', 'COPYING', 'README.md',
                         'com.stevenjaycohen.deskspace.desktop',
                         'schemas/org.gnome.shell.extensions.deskspace.gschema.xml']:
                self.assertIn(name, names)
            languages = (REPO / 'po/LINGUAS').read_text().split()
            for language in languages:
                self.assertIn(f'locale/{language}/LC_MESSAGES/deskspace.mo', names)
            for name in names:
                self.assertNotIn('gschemas.compiled', name)
                self.assertFalse(name.startswith(('tests/', 'tools/', 'node_modules/', 'packaging/')))
                self.assertFalse(name.endswith(('.py', '.tar.gz', '.po', '.pot', '.sh')))
                if name.endswith('.js'):
                    # Every static relative ESM import must resolve inside the archive.
                    code = archive.read(name).decode()
                    for dependency in re.findall(r"from ['\"](\.[^'\"]+)['\"]", code):
                        resolved = posixpath.normpath(posixpath.join(posixpath.dirname(name), dependency))
                        self.assertIn(resolved, names, f'{name}: {dependency}')
            for name in ['app/deskspace.js', 'app/createThumbnail.js']:
                self.assertEqual((archive.getinfo(name).external_attr >> 16) & 0o777, 0o755)

    def test_archive_runtime_sources_match_the_checkout(self):
        with zipfile.ZipFile(REPO / f'{installer.UUID}.zip') as archive:
            for name in archive.namelist():
                if name.endswith(('.js', '.json', '.xml', '.css', '.svg', '.desktop')):
                    self.assertEqual(archive.read(name), (REPO / name).read_bytes(), name)


if __name__ == '__main__':
    unittest.main()
