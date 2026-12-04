#!/usr/bin/python3
# SPDX-License-Identifier: GPL-3.0-only
"""Build a GNOME Extensions ZIP from an explicit runtime file list."""
from pathlib import Path
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent
FILES = ['metadata.json', 'extension.js', 'prefs.js', 'workspaceBehaviors.js',
         'maximizeWorkspace.js', 'windowAttentionBell.js', 'dialogFocus.js',
         'schemas/org.gnome.shell.extensions.flowspace.gschema.xml', 'README.md', 'COPYING']


def build():
    subprocess.run(['glib-compile-schemas', '--strict', '--dry-run', str(ROOT / 'schemas')], check=True)
    archive = ROOT / 'flowspace@stevenjaycohen.com.zip'
    with tempfile.TemporaryDirectory(prefix='.flowspace-build-', dir=ROOT) as directory:
        staged = Path(directory) / archive.name
        with zipfile.ZipFile(staged, 'w', compression=zipfile.ZIP_DEFLATED) as output:
            for name in FILES:
                output.write(ROOT / name, name)
        staged.replace(archive)
    print(f'Built {archive.name} ({archive.stat().st_size:,} bytes)')


if __name__ == '__main__':
    build()
