# Contributing to Deskspace

See [README.md](README.md) for the user guide. This document covers installation from source, development, packaging, and review notes.

## Install from source

With the build and runtime dependencies below installed, run these commands from this
repository. The installer builds and installs both components for your user account:

```bash
gnome-extensions disable deskspace@stevenjaycohen.com
./local_install.sh
gnome-extensions disable ding@rastersoft.com
```

Skip a disable command if that extension is not installed. Then log out and back in
before enabling Deskspace in GNOME Extensions. The installer preserves Deskspace settings
and Desktop files, refuses unrecognized changes, and removes obsolete files only when
they belong to its own installation manifest. It does not migrate other installations.

Deskspace's settings are separate from DING's; saved icon positions remain shared file
metadata. See [the component interface guide](BACKEND_INTERFACE.md) for app-only and
extension-only installations, discovery paths, and compatibility checks.

## Runtime requirements

- GNOME Shell 51 on Wayland; tested on Debian Testing
- GJS, GTK 4, libadwaita, and the GObject introspection libraries used by the desktop application
- Nautilus (Debian package version 50 or later)
- File Roller 3.38 or later, or GNOME AutoAr with its GObject introspection files
- An existing Desktop folder

## How it works

Deskspace has a separately installed GTK4 desktop application and a GNOME Shell
extension. Unlike DING's standard desktop window behavior, Deskspace uses native
workspace membership for its desktop surfaces so they stay on workspace 1. GNOME Shell
manages the workspace, Alt-Tab, and Overview interactions; the GTK application provides
the icons and file operations. The extension ZIP contains no GTK application code.

The extension checks that desktop windows belong to its own Wayland client. On multi-monitor setups, it hides secondary desktop surfaces when you leave workspace 1 and restores them when you return.

A small GNOME 51 dash adapter hides only Deskspace's running dock icon while retaining its
Alt-Tab entry and Overview preview. It leaves application identities unchanged and restores
icon visibility when disabled.

The optional desktop fade uses Shell's per-actor `skipNextEffect()` before the owned
desktop surface maps, then animates only its opacity. It does not override Shell methods,
change global animation settings, or start the GTK process before Shell's existing
`startup-complete` readiness point. The new Files and dock preferences default to
on. The fade duration defaults to 2.5 seconds, ranges from 0 (off) to 5 seconds, and is
adjustable in 0.1-second steps. The fade waits for the GTK title to identify the surface and, when starting on Deskspace,
for the initial Overview exit to finish. Preferences use two columns with scrolling as a
fallback for small displays.


## Build and test locally

Build dependencies are Python 3, Meson 1.1 or later, Ninja, gettext tools, and
`glib-compile-schemas`. For a staged build that does not change your installed extension:

```bash
meson setup .build --prefix=/deskspace
meson compile -C .build
meson install -C .build --destdir="$PWD/.stage" --no-rebuild
```

Run the automated model tests with Node.js:

```bash
node --experimental-vm-modules tests/workspaces.test.cjs
python3 -B -m unittest discover -s tests -p 'test_packaging.py'
```

The JavaScript tests use GNOME/Mutter substitutes. The installer tests use temporary
prefixes. Neither replaces a real session test. An additional bounded integration runner
starts a headless GNOME Shell 51 with private settings, D-Bus, Desktop files, and virtual
monitors; it needs permission to run a nested graphical session:

```bash
python3 -B tests/run_gnome_integration.py --monitors 2
```

It does not install into the user's live session. See [validation results](tests/VALIDATION.md)
for checks actually performed and remaining manual checks.

To build a ZIP for [extensions.gnome.org](https://extensions.gnome.org/upload/), run:

```bash
./export-zip.sh --replace
```

This builds two archives, kept in the repository alongside the source:

- `deskspace@stevenjaycohen.com.zip`: the Shell extension for GNOME Extensions.
- `deskspace-desktop.tar.gz`: the independently installable desktop application.

Rebuild both before a release. `--replace` replaces the previous archives after building
both successfully; without it, the exporter refuses to overwrite them. The builder uses
its own temporary staging directory. Committing or publishing artifacts is a separate step.

It includes the GSettings schema XML without the local build's `gschemas.compiled` cache.

The `app/` JavaScript files ship only in the application archive. `extension.js` discovers
the installed application and launches its `app/deskspace.js` as an authenticated Wayland
subprocess. GNOME Extensions preferences loads the application's shared settings UI without
needing the desktop process to run. No installer or application payload is included in
the extension ZIP.

## Application identity

The desktop application installer owns `com.stevenjaycohen.deskspace.desktop`, so GNOME
can identify Deskspace in Alt-Tab. The extension does not create application descriptors.
The checked installer preserves customized descriptors. Disabling the extension stops
its desktop process but leaves the application installed for the next enable.

## Review notes

The frontend and desktop application share interface version 2. Metadata deliberately
omits an upload version; GNOME Extensions assigns its numeric version on upload.
Application modules use ES imports; Shell event emitters and owned resources are cleaned
up during disable. The private integration probe is test code and is not packaged.

The empty-workspace Overview behavior waits for an existing stage grab to end before
opening Overview, then rechecks the active workspace. This prevents a workspace animation
and Overview from selecting different workspaces. It uses `Clutter.Stage.is_grabbed` and
`notify::is-grabbed`, with no fixed animation delay or private animation override.

## Desktop launcher security

To launch a `.desktop` file from your Desktop folder, the folder and launcher must be writable only by you, and you must enable **Allow Launching** from the launcher's right-click menu.


## Feature origins and licensing

Beyond its foundation in DING, Deskspace's optional features draw on these extensions:

* [Maximize Window Into New Workspace](https://github.com/kyledross/gnome-shell-extension-maximize-to-empty-workspace)
  by kyledross inspired separating maximized and fullscreen applications into workspaces
  and regrouping restored windows. Deskspace adapts its version 5 implementation in
  `maximizeWorkspace.js`, retaining the GPL-2.0-or-later license notice.
* [Overview on empty workspace](https://github.com/fthx/overview-on-empty-workspace)
  by fthx inspired opening Activities Overview when a workspace becomes empty.
  Deskspace implements this behavior independently.
* **Window Is Ready – Notification Remover** by nunofarruca
  (`windowIsReady_Remover@nunofarruca@gmail.com`) inspired the alternative to window-attention
  banners. Deskspace's independent implementation requests the system bell while retaining
  the notification in GNOME's notification list, without taking focus. It preserves the
  normal banner when sound is disabled or a sound request fails.

These features are built into Deskspace and have their own preference switches; installing
the original extensions is not required. Their authors deserve credit for the ideas and,
where adapted, the code that helped shape Deskspace.
