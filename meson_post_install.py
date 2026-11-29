#!/usr/bin/python3

import json
import os
from pathlib import Path
import subprocess
import sys

extension_uuid, extension_name, install_app, install_extension, schema_dir, extension_dir, application_dir = sys.argv[1:]

def staged(path):
    destdir = os.environ.get('DESTDIR')
    return Path(destdir) / path.lstrip('/') if destdir else Path(path)

if install_extension == 'true':
    directory = staged(extension_dir)
    subprocess.run(['glib-compile-schemas', str(directory / 'schemas')], check=True)
    if extension_uuid != 'deskspace@stevenjaycohen.com' or extension_name != 'Deskspace':
        metadata_path = directory / 'metadata.json'
        metadata = json.loads(metadata_path.read_text())
        metadata.update(uuid=extension_uuid, name=extension_name)
        metadata_path.write_text(json.dumps(metadata, indent=4) + '\n')

if install_app == 'true':
    subprocess.run(['glib-compile-schemas', str(staged(application_dir) / 'schemas')], check=True)
    if not os.environ.get('DESTDIR'):
        subprocess.run(['glib-compile-schemas', schema_dir], check=True)
