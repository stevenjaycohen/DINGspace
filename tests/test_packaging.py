# SPDX-License-Identifier: GPL-3.0-only
import importlib.util
import json
import os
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
            installer.APP + 'backend.json': b'{"interface_version":1}',
            installer.APP + 'app/deskspace.js': b'#!/usr/bin/env -S gjs -m\n',
            installer.APP + 'schemas/org.gnome.shell.extensions.deskspace.gschema.xml': self.xml,
            installer.EXTENSION + 'metadata.json': b'{"uuid":"deskspace@stevenjaycohen.com"}',
            installer.EXTENSION + 'extension.js': b'// new frontend\n',
            installer.EXTENSION + 'schemas/org.gnome.shell.extensions.deskspace.gschema.xml': self.xml,
            installer.DESKTOP: (REPO / 'com.stevenjaycohen.deskspace.desktop').read_bytes(),
            installer.SCHEMA: self.xml,
        }
        for name, data in self.files.items():
            self.write(self.payload, name, data)
        (self.payload / (installer.APP + 'app/deskspace.js')).chmod(0o755)

    @staticmethod
    def write(root, name, data):
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def manifest(self, components=None):
        return installer.payload_manifest(self.payload, components or ['app', 'extension'])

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
        self.assertTrue(os.access(self.prefix / (installer.APP + 'app/deskspace.js'), os.X_OK))
        self.assertTrue((self.prefix / 'share/glib-2.0/schemas/gschemas.compiled').is_file())
        self.assertEqual(json.loads((self.prefix / installer.STATE).read_text())['files'], self.manifest()['files'])

    def test_modified_managed_file_aborts_before_any_changes(self):
        self.install()
        self.write(self.prefix, installer.APP + 'app/deskspace.js', b'my changes')
        before = self.snapshot()
        with self.assertRaisesRegex(ValueError, 'modified/unrecognized'):
            self.install()
        self.assertEqual(self.snapshot(), before)

    def test_obsolete_owned_file_is_removed_on_upgrade(self):
        name = installer.APP + 'obsolete.js'
        self.write(self.payload, name, b'previous Deskspace file')
        self.install()
        (self.payload / name).unlink()
        self.install()
        self.assertFalse((self.prefix / name).exists())

    def test_customized_application_descriptor_is_preserved(self):
        self.write(self.prefix, installer.DESKTOP, b'customized identity')
        self.install()
        self.assertEqual((self.prefix / installer.DESKTOP).read_bytes(), b'customized identity')
        self.assertNotIn(installer.DESKTOP, json.loads((self.prefix / installer.STATE).read_text())['files'])

    def test_changed_payload_fails_integrity_before_writing(self):
        manifest = self.manifest()
        self.write(self.payload, installer.APP + 'backend.json', b'changed after hashing')
        with self.assertRaisesRegex(ValueError, 'integrity'):
            installer.install(self.payload, self.prefix, manifest)
        self.assertFalse(self.prefix.exists())

    def test_failed_schema_compile_restores_exact_prior_files_and_removes_new_files(self):
        self.install()
        before = self.snapshot()
        self.write(self.payload, installer.APP + 'backend.json', b'{"interface_version":2}')
        self.write(self.payload, installer.APP + 'new/deep/file.js', b'new file')
        with patch.object(installer.subprocess, 'run', side_effect=subprocess.CalledProcessError(1, 'glib-compile-schemas')):
            with self.assertRaises(subprocess.CalledProcessError):
                self.install()
        self.assertEqual(self.snapshot(), before)
        self.assertFalse((self.prefix / (installer.APP + 'new')).exists())

    def test_unrecognized_files_are_not_silently_removed(self):
        self.write(self.prefix, installer.EXTENSION + 'my-notes.txt', b'user work')
        with self.assertRaisesRegex(ValueError, 'modified/unrecognized'):
            self.install()
        self.assertEqual((self.prefix / (installer.EXTENSION + 'my-notes.txt')).read_bytes(), b'user work')

    def test_app_only_upgrade_leaves_frontend_and_its_ownership_unchanged(self):
        self.install()
        frontend = self.prefix / (installer.EXTENSION + 'extension.js')
        before = (frontend.read_bytes(), frontend.stat().st_mtime_ns)
        self.install(['app'])
        self.assertEqual((frontend.read_bytes(), frontend.stat().st_mtime_ns), before)
        self.assertIn(installer.EXTENSION + 'extension.js', json.loads((self.prefix / installer.STATE).read_text())['files'])

    def test_symlinks_cannot_redirect_installation_writes(self):
        target = self.root / 'other'
        target.mkdir()
        self.prefix.mkdir()
        (self.prefix / 'share').symlink_to(target, target_is_directory=True)
        with self.assertRaisesRegex(ValueError, 'symlink'):
            self.install()
        self.assertEqual(list(target.iterdir()), [])

    def test_active_desktop_blocks_installation_before_writes(self):
        with patch.dict(os.environ, {'XDG_DATA_HOME': str(self.prefix / 'share'), 'DBUS_SESSION_BUS_ADDRESS': 'test'}):
            result = subprocess.CompletedProcess([], 0, installer.UUID + '\n', '')
            with patch.object(installer.subprocess, 'run', return_value=result):
                with self.assertRaisesRegex(ValueError, 'Disable Deskspace'):
                    self.install()
        self.assertFalse(self.prefix.exists())

    def test_invalid_existing_manifest_is_not_overwritten(self):
        self.write(self.prefix, installer.STATE, b'{"version":2,"files":{}}')
        with self.assertRaisesRegex(ValueError, 'Unrecognized'):
            self.install()
        self.assertEqual((self.prefix / installer.STATE).read_bytes(), b'{"version":2,"files":{}}')


if __name__ == '__main__':
    unittest.main()
