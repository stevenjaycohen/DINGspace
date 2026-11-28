# Contributing to DINGspace

See [README.md](README.md) for the user guide. This document covers installation from source, development, packaging, and review notes.

## Install from source

If you're installing before the GNOME Extensions listing is available, clone this repository and run:

```bash
./local_install.sh
gnome-extensions disable ding@rastersoft.com
gnome-extensions enable dingspace@stevenjaycohen.com
```

Run these commands from the repository directory. Disable DING first if it is currently running. DINGspace's settings are separate from DING's, so existing DING preferences are not imported automatically.

## Runtime requirements

- GNOME Shell 51 on Wayland; tested on Debian Testing
- Nautilus (Debian package version 50 or later)
- File Roller 3.38 or later, or GNOME AutoAr with its GObject introspection files
- An existing Desktop folder

## How it works

DINGspace contains a GTK4 desktop application and a GNOME Shell extension. Unlike DING's standard desktop window behavior, DINGspace uses native workspace membership for its desktop surfaces so they stay on workspace 1. GNOME Shell manages the workspace, Alt-Tab, and Overview interactions; the GTK application provides the icons and file operations.

The extension checks that desktop windows belong to its own Wayland client. On multi-monitor setups, it hides secondary desktop surfaces when you leave workspace 1 and restores them when you return.

A small GNOME 51 dash adapter hides only Desktop's running dock icon while retaining its
Alt-Tab entry and Overview preview. It leaves application identities unchanged and restores
icon visibility when disabled.

The optional desktop fade uses Shell's per-actor `skipNextEffect()` before the owned
desktop surface maps, then animates only its opacity. It does not override Shell methods,
change global animation settings, or start the GTK process before Shell's existing
`startup-complete` readiness point. The new Files and dock preferences default to
on. The fade duration defaults to 2.5 seconds, ranges from 0 (off) to 5 seconds, and is
adjustable in 0.1-second steps. The fade waits for the GTK title to identify the surface and, when starting on Desktop,
for the initial Overview exit to finish. Preferences use two columns with scrolling as a
fallback for small displays.

Temporary `DINGspace fade:` journal messages record owned surface preparation, resize,
map, Overview waiting, and fade events, including opacity and scale. They diagnose why
an animation might precede the fade. Startup also hides the owned native Overview previews until Overview
has completely closed, then restores them for normal Overview use. This addresses the
separate clone animation, which has been confirmed in a login test. These diagnostics do
not trace other applications or individual frames.

## Build and test locally

Install the project's build dependencies, including Meson, Ninja, and gettext tools. Then run:

```bash
meson setup --prefix="$HOME/.local/" --localedir=share/gnome-shell/extensions/dingspace@stevenjaycohen.com/locale .build
ninja -C .build install
```

Run the automated model tests with Node.js:

```bash
node --experimental-vm-modules --test tests/*.test.cjs
```

These tests use GNOME/Mutter substitutes and don't replace testing in a real GNOME 51 Wayland session. DINGspace has also been tested in GNOME 51/Wayland; see the test code for the automated coverage.

To build a ZIP for [extensions.gnome.org](https://extensions.gnome.org/upload/), run:

```bash
./export-zip.sh --replace
```

The upload archive, `dingspace@stevenjaycohen.com.zip`, is kept in the repository alongside
the source. Before each release, rebuild it and commit it with the corresponding source
changes. `--replace` replaces the previous ZIP only after a successful build; without that
option the exporter refuses to overwrite it. Existing build staging directories are never
replaced automatically.

It includes the GSettings schema XML without the local build's `gschemas.compiled` cache.

The `app/` JavaScript files are required by DINGspace's separate GTK4 desktop application.
`extension.js` launches `app/ding.js` as a subprocess; that application loads its own modules.
These files are therefore not all reachable through imports from Shell's `extension.js` or
`prefs.js`. An import-reachability warning for them does not mean they can be removed or
imported into the Shell process.

## Application identity

DINGspace registers its bundled `com.stevenjaycohen.dingspace.desktop` entry automatically for installs from GNOME Extensions, so GNOME can identify the desktop in Alt-Tab. It never overwrites an existing entry. The entry remains after disabling or uninstalling DINGspace; if you uninstall, you may remove it manually from `~/.local/share/applications/` (or your custom `XDG_DATA_HOME/applications/` location).

## Desktop launcher security

To launch a `.desktop` file from your Desktop folder, the folder and launcher must be writable only by you, and you must enable **Allow Launching** from the launcher's right-click menu.


## Feature origins and licensing

Beyond its foundation in DING, DINGspace's optional features draw on these extensions:

* [Maximize Window Into New Workspace](https://github.com/kyledross/gnome-shell-extension-maximize-to-empty-workspace)
  by kyledross inspired separating maximized and fullscreen applications into workspaces
  and regrouping restored windows. DINGspace adapts its version 5 implementation in
  `maximizeWorkspace.js`, retaining the GPL-2.0-or-later license notice.
* [Overview on empty workspace](https://github.com/fthx/overview-on-empty-workspace)
  by fthx inspired opening Activities Overview when a workspace becomes empty.
  DINGspace implements this behavior independently.
* **Window Is Ready – Notification Remover** by nunofarruca
  (`windowIsReady_Remover@nunofarruca@gmail.com`) inspired the alternative to window-attention
  banners. DINGspace's independent implementation requests the system bell while retaining
  the notification in GNOME's notification list, without taking focus. It preserves the
  normal banner when sound is disabled or a sound request fails.

These features are built into DINGspace and have their own preference switches; installing
the original extensions is not required. Their authors deserve credit for the ideas and,
where adapted, the code that helped shape DINGspace.
