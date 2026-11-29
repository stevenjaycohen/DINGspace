#!/bin/sh

set -e

if [ ! -d "$HOME/.local/share/gnome-shell/extensions/deskspace@stevenjaycohen.com" ]; then
        echo "Deskspace is not installed locally." >&2
        exit 1
fi
./local_install.sh
./kill.py
