# Contributing to Deskspace

See [README.md](README.md) for the user guide. This document covers installation from source, development, packaging, and review notes.

## Install from source

With the build and runtime dependencies below installed, run these commands from this
repository. The installer builds and installs the unified extension for your user account:

```bash
./local_install.sh
gnome-extensions disable ding@rastersoft.com
```

Skip the DING disable command if that extension is not installed. Deskspace can stay
enabled during installation; log out and back in to load updated code. On a fresh
installation, enable Deskspace in GNOME Extensions. The installer preserves Deskspace settings
and Desktop files, refuses unrecognized changes, and removes obsolete files only when
they belong to its own installation manifest. It does not migrate other installations.

Deskspace's settings are separate from DING's; saved icon positions remain shared file
metadata. See [the process interface guide](BACKEND_INTERFACE.md) for bundled paths and compatibility checks.

## Runtime requirements

- GNOME Shell 51 on Wayland; tested on Debian Testing
- GJS, GTK 4, libadwaita, and the GObject introspection libraries used by the desktop application
- Nautilus (Debian package version 50 or later)
- File Roller 3.38 or later, or GNOME AutoAr with its GObject introspection files
- An existing Desktop folder

## How it works

Deskspace bundles a GTK4 desktop application inside its GNOME Shell extension. Unlike DING's standard desktop window behavior, Deskspace uses native
workspace membership for its desktop surfaces so they stay on workspace 1. GNOME Shell
manages the workspace, Alt-Tab, and Overview interactions; the GTK application provides
the icons and file operations. The application runs in a separate authenticated Wayland subprocess.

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

This produces one archive, `deskspace@stevenjaycohen.com.zip`, containing the Shell
modules, `app/`, resources, local schema XML, translations, license, and documentation.
`--replace` replaces the previous ZIP only after the staged build succeeds. Without it,
the exporter refuses to overwrite an archive. Publishing is a separate step.

The upload ZIP excludes `gschemas.compiled`, build scripts, installers, and test dependencies.
GNOME Extensions compiles its schema on installation. Source installation uses the same
extension directory layout and compiles the private cache. Both processes use the same
schema ID and dconf path, preserving existing preference values. No system schema install
is needed. The source installer checks hashes, preserves user work, and rolls back failures.
It can reuse extension fingerprints from the old split installer while leaving the old
standalone application, schema, descriptor, and installation manifest untouched.

The native runner tests the current release ZIP, so rebuild it before native tests.
GNOME Extensions preferences imports the bundled two-column settings UI without requiring
the desktop process to run. All application JS modules are installed through `app/meson.build`;
translations live in extension-local `locale/`, icons and CSS under `app/`.

## Lifecycle diagnostics

Extra desktop exit and startup-timeout messages are off by default. To enable them
for troubleshooting your local installation, run:

```bash
gsettings --schemadir "$HOME/.local/share/gnome-shell/extensions/deskspace@stevenjaycohen.com/schemas" set org.gnome.shell.extensions.deskspace debug-logging true
journalctl --user --since '10 minutes ago' --grep='Deskspace' --no-pager
```

Set `debug-logging` to `false` with the same command to turn them off. Changes take
effect immediately. This switch controls the extra lifecycle diagnostics; existing
error reporting and application output remain available. It doesn't create log files.

## Application identity

Before spawning the desktop, Deskspace registers the bundled
`com.stevenjaycohen.deskspace.desktop` in the user's XDG applications directory using an
exclusive copy. Existing descriptors are preserved byte for byte. The GTK process keeps
this GApplication/D-Bus identity; mapped desktop surfaces use the Wayland application ID
`org.gnome.Nautilus` to join Files' native Alt-Tab group. The Files dock entry stays visible,
and its New Window action launches Nautilus. No Nautilus descriptor is modified.
The launcher waits for Shell's application cache to notice Deskspace's descriptor;
this wait is cancellable and bounded. The descriptor enables the extension; it never starts a detached desktop.
Disabling stops the owned subprocess and leaves the descriptor for the next enable.
Preferences do not register an application or launch a desktop process.

## Review notes

The bundled frontend and desktop application share interface version 2. Metadata deliberately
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
