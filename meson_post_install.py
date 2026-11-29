#!/usr/bin/python3

import os
import subprocess
import sys

prefix = os.environ['MESON_INSTALL_DESTDIR_PREFIX']
schemadir = os.path.join(prefix, 'share', 'glib-2.0', 'schemas')

extension_uuid = sys.argv[1]
extension_name = sys.argv[2]
extension_schemadir = os.path.join(prefix, 'share', 'gnome-shell', 'extensions',
                                 extension_uuid, 'schemas')
application_schemadir = os.path.join(prefix, 'share', 'dingspace', 'schemas')
for directory in (extension_schemadir, application_schemadir):
    if os.path.isdir(directory):
        subprocess.run(['glib-compile-schemas', directory], check=True)


if os.path.isdir(extension_schemadir) and ((extension_uuid != 'dingspace@stevenjaycohen.com') or (extension_name != 'DINGspace')):
    metadata_path = os.path.join(prefix, 'share/gnome-shell/extensions', extension_uuid, 'metadata.json')
    with open(metadata_path, "r") as metadata_file:
        metadata_contents = metadata_file.read()
    metadata_contents = metadata_contents.replace('"dingspace@stevenjaycohen.com"', f'"{extension_uuid}"')
    metadata_contents = metadata_contents.replace('"DINGspace"', f'"{extension_name}"')
    with open(metadata_path, "w") as metadata_file:
        metadata_file.write(metadata_contents)

# Packaging tools define DESTDIR and this isn't needed for them
if 'DESTDIR' not in os.environ:
    print('Compiling GSettings schemas...')
    if os.path.isdir(schemadir):
        subprocess.run(['glib-compile-schemas', schemadir], check=True)
    if os.path.isdir(application_schemadir) and prefix.startswith('/usr'):
        print('Reloading apparmor rules...')
        subprocess.call(['systemctl', 'reload', 'apparmor'])
