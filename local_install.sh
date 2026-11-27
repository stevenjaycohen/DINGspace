#!/bin/bash

rm -rf ~/.local/share/gnome-shell/extensions/dingspace@stevenjaycohen.com/*
rm -rf .build
mkdir .build
meson setup --prefix=$HOME/.local/ --localedir=share/gnome-shell/extensions/dingspace@stevenjaycohen.com/locale .build
ninja -C .build install
rm -rf .build
