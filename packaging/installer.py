#!/usr/bin/python3
# SPDX-License-Identifier: GPL-3.0-only
"""Install a checked DINGspace payload, preserving edits and rolling back failures."""
import argparse
import hashlib
import json
import os
import re
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import sys
import tempfile

UUID = 'dingspace@stevenjaycohen.com'
APP = 'share/dingspace/'
EXTENSION = f'share/gnome-shell/extensions/{UUID}/'
DESKTOP = 'share/applications/com.stevenjaycohen.dingspace.desktop'
SCHEMA = 'share/glib-2.0/schemas/org.gnome.shell.extensions.dingspace.gschema.xml'
STATE = APP + 'install-manifest.json'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def component(name):
    parts = PurePosixPath(name)
    if parts.is_absolute() or '..' in parts.parts or str(parts) != name or name == STATE:
        raise ValueError(f'Invalid payload path: {name}')
    if name.startswith(EXTENSION):
        return 'extension'
    if name.startswith(APP) or name in (DESKTOP, SCHEMA):
        return 'app'
    raise ValueError(f'File is outside DINGspace: {name}')


def checked_path(root, name):
    path = root / name
    for candidate in [root, *root.parents, *(root / parent for parent in path.relative_to(root).parents)]:
        if candidate.is_symlink():
            raise ValueError(f'Refusing a symlinked installation path: {candidate}')
    if path.is_symlink():
        raise ValueError(f'Refusing a symlinked installation file: {path}')
    return path


def payload_manifest(root, components):
    files = {}
    for path in sorted(root.rglob('*')):
        if path.is_symlink():
            raise ValueError(f'Payload contains a symlink: {path}')
        if path.is_file():
            name = path.relative_to(root).as_posix()
            if component(name) in components:
                files[name] = digest(path.read_bytes())
    return {'version': 1, 'components': components, 'files': files}


def build(source, workspace):
    builddir, destdir = workspace / 'build', workspace / 'stage'
    for command in [
        ['meson', 'setup', str(builddir), str(source), '--prefix=/dingspace'],
        ['meson', 'compile', '-C', str(builddir)],
        ['meson', 'install', '-C', str(builddir), '--destdir', str(destdir), '--no-rebuild'],
    ]:
        subprocess.run(command, check=True)
    return destdir / 'dingspace'


def install(payload, prefix, manifest, legacy):
    prefix = prefix.absolute()
    selected = set(manifest['components'])
    if manifest.get('version') != 1 or not selected or not selected <= {'app', 'extension'}:
        raise ValueError('Unsupported installation payload')
    incoming = manifest['files']
    for name, expected in incoming.items():
        if component(name) not in selected:
            raise ValueError(f'Unselected component in payload: {name}')
        path = checked_path(payload, name)
        if digest(path.read_bytes()) != expected:
            raise ValueError(f'Payload integrity check failed: {name}')

    # A source migration must not remove files still used by a running desktop.
    user_data = Path(os.environ.get('XDG_DATA_HOME', Path.home() / '.local/share'))
    if prefix / EXTENSION.rstrip('/') == user_data / 'gnome-shell/extensions' / UUID:
        if os.environ.get('DBUS_SESSION_BUS_ADDRESS'):
            result = subprocess.run(['gnome-extensions', 'list', '--enabled'], capture_output=True,
                                    text=True, timeout=5)
            if result.returncode or UUID in result.stdout.splitlines():
                raise ValueError('Disable DINGspace before installing. After migration, log out and back in before enabling it.')

    state_path = checked_path(prefix, STATE)
    previous_state = json.loads(state_path.read_text()) if state_path.exists() else {'version': 1, 'files': {}}
    if previous_state.get('version') != 1 or not isinstance(previous_state.get('files'), dict):
        raise ValueError('Unrecognized existing installation manifest; no files were changed.')
    previous = previous_state['files']
    if any(not isinstance(value, str) or not re.fullmatch('[0-9a-f]{64}', value) for value in previous.values()):
        raise ValueError('Invalid existing installation fingerprints; no files were changed.')
    for name in previous:
        component(name)
    candidates = set(incoming) | {name for name in previous if component(name) in selected}
    candidates |= {name for name in legacy if component(name) in selected and (prefix / name).exists()}
    for base in [APP, EXTENSION]:
        if component(base.rstrip('/') + '/placeholder') not in selected:
            continue
        root = checked_path(prefix, base.rstrip('/'))
        if root.exists():
            for path in root.rglob('*'):
                if path.is_symlink():
                    raise ValueError(f'Refusing a symlink: {path}')
                if path.is_file() and path != state_path:
                    candidates.add(path.relative_to(prefix).as_posix())

    preserved = set()
    for name in sorted(candidates):
        component(name)
        path = checked_path(prefix, name)
        if not path.exists():
            continue
        actual = digest(path.read_bytes())
        allowed = {incoming.get(name), previous.get(name), legacy.get(name)}
        if name == DESKTOP and actual not in allowed:
            preserved.add(name)
            print(f'Preserving customized application identity: {path}')
            continue
        if name.endswith('/schemas/gschemas.compiled'):
            xml = name.rsplit('/', 1)[0] + '/org.gnome.shell.extensions.dingspace.gschema.xml'
            xml_path = checked_path(prefix, xml)
            if xml_path.exists() and digest(xml_path.read_bytes()) in {
                    incoming.get(xml), previous.get(xml), legacy.get(xml)}:
                continue
        if actual not in allowed:
            raise ValueError(f'Refusing to overwrite or remove modified/unrecognized file: {path}')

    changes = {name: (checked_path(payload, name).read_bytes(),
                      checked_path(payload, name).stat().st_mode & 0o777)
               for name in incoming if name not in preserved}
    for name in candidates - set(incoming) - preserved:
        if (prefix / name).exists():
            changes[name] = None
    owned = {name: value for name, value in previous.items() if component(name) not in selected}
    owned.update({name: value for name, value in incoming.items() if name not in preserved})
    changes[STATE] = ((json.dumps({'version': 1, 'files': owned}, indent=2, sort_keys=True) + '\n').encode(), 0o644)
    global_cache = 'share/glib-2.0/schemas/gschemas.compiled'
    snapshots, created = {}, []

    def parents(path):
        missing = []
        while not path.exists():
            missing.append(path)
            path = path.parent
        for directory in reversed(missing):
            directory.mkdir()
            created.append(directory)

    def remember(name):
        path = checked_path(prefix, name)
        snapshots[name] = (path.read_bytes(), path.stat()) if path.exists() else None

    for name in changes:
        remember(name)
    if 'app' in selected:
        remember(global_cache)
    try:
        for name, content in changes.items():
            path = prefix / name
            if content is None:
                path.unlink()
            else:
                parents(path.parent)
                path.write_bytes(content[0])
                path.chmod(content[1])
        if 'app' in selected:
            subprocess.run(['glib-compile-schemas', str(prefix / 'share/glib-2.0/schemas')], check=True)
    except BaseException:
        for name, snapshot in reversed(list(snapshots.items())):
            path = prefix / name
            if snapshot is None:
                if path.exists():
                    path.unlink()
            else:
                data, stat = snapshot
                path.write_bytes(data)
                path.chmod(stat.st_mode & 0o7777)
                os.utime(path, ns=(stat.st_atime_ns, stat.st_mtime_ns))
        for directory in reversed(created):
            directory.rmdir()
        raise
    for name, content in changes.items():
        if content is None:
            directory = (prefix / name).parent
            while directory != prefix and directory.is_dir() and not any(directory.iterdir()):
                directory.rmdir()
                directory = directory.parent
    print(f'Installed DINGspace components: {", ".join(sorted(selected))}')
    print('Log out and back in before enabling the updated extension.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--prefix', type=Path, default=Path.home() / '.local')
    parser.add_argument('--source', type=Path)
    parser.add_argument('--payload', type=Path, default=Path(__file__).resolve().parent)
    args = parser.parse_args()
    if args.source:
        source = args.source.resolve()
        with tempfile.TemporaryDirectory(prefix='.dingspace-install-', dir=source) as directory:
            payload = build(source, Path(directory))
            manifest = payload_manifest(payload, ['app', 'extension'])
            install(payload, args.prefix, manifest,
                    json.loads((source / 'packaging/legacy-layout.json').read_text()))
    else:
        install(args.payload, args.prefix, json.loads((args.payload / 'payload.json').read_text()),
                json.loads((args.payload / 'legacy-layout.json').read_text()))


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        print(f'DINGspace installation failed: {error}', file=sys.stderr)
        sys.exit(1)
