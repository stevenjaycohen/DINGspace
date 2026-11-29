#!/usr/bin/env python3

import subprocess

# Restart through Shell's lifecycle instead of killing every deskspace.js process,
# which could also terminate the original DING or a standalone test instance.
uuid = 'deskspace@stevenjaycohen.com'
subprocess.run(['gnome-extensions', 'disable', uuid], check=True)
subprocess.run(['gnome-extensions', 'enable', uuid], check=True)
