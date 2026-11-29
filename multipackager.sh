#!/bin/sh

rm -rf _build
meson setup _build --prefix=/usr -Dextension_uuid=deskspace@stevenjaycohen.com -Dextension_name="Deskspace"
ninja -C _build
DESTDIR=$1 ninja -C _build install
