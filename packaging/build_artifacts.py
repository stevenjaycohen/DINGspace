#!/usr/bin/python3
# SPDX-License-Identifier: GPL-3.0-only
"""Build the complete Deskspace GNOME Extensions ZIP."""
import argparse
from pathlib import Path
import shutil
import sys
import tempfile
import zipfile

sys.dont_write_bytecode = True
from installer import UUID, build


def artifacts(source, output, replace=False):
    output.mkdir(parents=True, exist_ok=True)
    frontend = output / f'{UUID}.zip'
    if not replace and frontend.exists():
        raise ValueError('An archive already exists; use --replace to rebuild it.')
    with tempfile.TemporaryDirectory(prefix='.deskspace-release-', dir=source) as directory:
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
        previous = {path: path.read_bytes() if path.exists() else None for path in (frontend,)}
        try:
            shutil.copyfile(zipped, frontend)
        except OSError:
            for path, data in previous.items():
                if data is None:
                    if path.exists():
                        path.unlink()
                else:
                    path.write_bytes(data)
            raise
    return (frontend,)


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
