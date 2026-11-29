# Deskspace desktop application interface

Deskspace has two independently installable components in this repository:

- The GNOME Shell extension manages workspaces and Shell integration.
- The GTK application manages desktop surfaces, icons, settings, and file operations.

The extension package does not contain the GTK application. No packages are installed
automatically. Install the application before enabling the extension.

## Install the application from source

For a local source installation of both components, run `./local_install.sh` after
disabling Deskspace. It builds and checks a staged installation before updating files,
preserves a customized application descriptor, and refuses to overwrite unrecognized
changes. Obsolete owned files are removed only when their content matches the previous
installation manifest. Settings in dconf and Desktop files are not removed. No migration
from other installations is performed. Log out and back in after an update; Shell may
still have old modules cached.

`./export-zip.sh --replace` builds two independent artifacts:

- `deskspace@stevenjaycohen.com.zip`: the Shell frontend for extensions.gnome.org.
- `deskspace-desktop.tar.gz`: the desktop application, with `install.py` and a checked
  payload manifest. Extract it into an empty directory and run `python3 install.py`
  (default prefix `~/.local`, or pass `--prefix`). Install it before enabling the frontend.

With the project's existing build tools and GTK application runtime dependencies installed:

```bash
meson setup .build-app --prefix="$HOME/.local" -Dinstall_extension=false -Dinstall_app=true
meson compile -C .build-app
meson install -C .build-app
```

To build only the extension, use a different build directory and
`-Dinstall_extension=true -Dinstall_app=false`. The default build installs both components.
The application requires GJS and the GI libraries imported by `app/deskspace.js` and its
modules; moving it out of the extension does not remove those runtime dependencies.

The single authoritative schema XML remains in `schemas/`. Each component installs its
own private copy/cache under its data directory, with the same ID and dconf path so all
controls share the user's existing values. The app additionally owns the global schema
XML for command-line tools. The frontend metadata declares its schema ID explicitly.
Only the component being installed compiles its private cache. The frontend ZIP ships
XML only; GNOME compiles it when installing the ZIP. The app owns its translations and
icons, and GNOME Extensions preferences loads that app's shared settings UI without
requiring the desktop process to be running. Installers do not reload system services.

## Discovery and compatibility

The application installs `deskspace/backend.json` below its XDG data directory, alongside
`backendProtocol.js`, `app/`, local schemas, and translations. Its `.desktop` identity is
installed in the prefix's `share/applications` directory. The extension searches the user
data directory, then the system XDG data directories, in their normal order. A custom
prefix must be included in the session's `XDG_DATA_DIRS`.

Interface version **2** requires this manifest:

```json
{
  "interface_version": 2,
  "application_id": "com.stevenjaycohen.deskspace",
  "entry_point": "app/deskspace.js"
}
```

Version 2 identifies the primary desktop window by its **Deskspace** title. Update both
components together; the compatibility check rejects a mixed installation. The extension
UUID is `deskspace@stevenjaycohen.com`, the application ID is
`com.stevenjaycohen.deskspace`, and the schema is `org.gnome.shell.extensions.deskspace`
at `/org/gnome/shell/extensions/deskspace/`. Secondary-monitor window titles remain
internal protocol identifiers. Deskspace does not recognize or migrate another identity.

The extension checks the manifest and executable before spawning anything. A broken or
incompatible higher-priority installation produces an error instead of silently selecting
another installation. Missing and incompatible applications produce a Shell notification;
they do not start a retry loop. Install or repair the application, then disable and enable
Deskspace to retry.

The launch arguments are:

```text
<data-root>/deskspace/app/deskspace.js -E -P <data-root>/deskspace/app --extension-interface 2
```

The backend checks `--extension-interface` before starting GTK windows. A mismatch exits
with status **78**, which the extension reports without respawning. Interpreter/executable
failures (126/127) also stop automatic relaunch, as does a nonzero exit before the backend
has acknowledged startup or produced its first owned surface. This covers missing runtime
libraries without repeated launches. Ordinary crashes after successful startup retain the
existing restart behavior. Interface changes must update both `backendProtocol.js` and `backend.json`.

## Wayland and D-Bus

The Shell extension still spawns the application directly through
`Meta.WaylandClient.new_subprocess()`. It retains that exact client for `owns_window()`;
window titles or application IDs alone never establish ownership. The application must
remain in that subprocess and use its inherited Wayland connection. Do not replace this
launch with D-Bus activation, a background service, or a detached launcher.

The application retains ID `com.stevenjaycohen.deskspace` and its normal GApplication
action path `/com/stevenjaycohen/deskspace`. It advertises the interface as the unsigned
integer state of the `backendInterfaceVersion` action. Existing application actions,
including `changeDesktopIconSettings`, keep their names.

The extension retains bus name `com.stevenjaycohen.deskspace.extension` and exports its
action group at `/com/stevenjaycohen/deskspace/extension/control`:

- `desktopGeometry`: existing monitor geometry array, including scale and work-area margins.
- `desktopWorkspaceActive`: whether the first workspace is active.
- `desktopOverviewActive`: whether Overview styling is active.
- `disableTimer`: acknowledgement that Desktop has started.

The first workspace, multi-monitor geometry, file metadata, icon coordinates, application
identity, preferences, and file-operation interfaces remain unchanged by this separation.
Disabling the extension cancels pending discovery and terminates its owned application;
the installed application files remain available for the next enable.
