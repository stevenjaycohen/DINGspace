#!/usr/bin/python3
# SPDX-License-Identifier: GPL-3.0-only
"""Build the frontend ZIP and separately installable desktop application archive."""
import argparse
import json
from pathlib import Path
import shutil
import sys
import tarfile
import tempfile
import zipfile

sys.dont_write_bytecode = True
from installer import UUID, build, payload_manifest


def artifacts(source, output, replace=False):
    output.mkdir(parents=True, exist_ok=True)
    frontend = output / f'{UUID}.zip'
    application = output / 'dingspace-desktop.tar.gz'
    if not replace and any(path.exists() for path in (frontend, application)):
        raise ValueError('An archive already exists; use --replace to rebuild it.')
    with tempfile.TemporaryDirectory(prefix='.dingspace-release-', dir=source) as directory:
        workspace = Path(directory)
        payload = build(source, workspace)
        extension = payload / f'share/gnome-shell/extensions/{UUID}'
        files = {path.relative_to(extension).as_posix(): path for path in extension.rglob('*')
                 if path.is_file() and path.name != 'gschemas.compiled'}
        for name in ['COPYING', 'README.md', 'CONTRIBUTING.md', 'BACKEND_INTERFACE.md']:
            files[name] = source / name
        zipped = workspace / frontend.name
        with zipfile.ZipFile(zipped, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
            for name, path in sorted(files.items()):
                archive.write(path, name)
        manifest = payload_manifest(payload, ['app'])
        manifest_path = workspace / 'payload.json'
        manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + '\n')
        tarred = workspace / application.name
        with tarfile.open(tarred, 'w:gz') as archive:
            for name in sorted(manifest['files']):
                archive.add(payload / name, arcname=name, recursive=False)
            for path, name in [(manifest_path, 'payload.json'),
                               (source / 'packaging/installer.py', 'install.py'),
                               (source / 'packaging/legacy-layout.json', 'legacy-layout.json'),
                               (source / 'COPYING', 'COPYING'),
                               (source / 'BACKEND_INTERFACE.md', 'BACKEND_INTERFACE.md')]:
                archive.add(path, arcname=name, recursive=False)
        # Both builds finish before replacing either existing upload artifact.
        previous = {path: path.read_bytes() if path.exists() else None for path in (frontend, application)}
        try:
            shutil.copyfile(zipped, frontend)
            shutil.copyfile(tarred, application)
        except OSError:
            for path, data in previous.items():
                if data is None:
                    if path.exists():
                        path.unlink()
                else:
                    path.write_bytes(data)
            raise
    return frontend, application


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--replace', action='store_true')
    parser.add_argument('--output-dir', type=Path)
    args = parser.parse_args()
    source = Path(__file__).resolve().parent.parent
    for path in artifacts(source, args.output_dir or source, args.replace):
        print(f'Created {path}')


if __name__ == '__main__':
    main()
