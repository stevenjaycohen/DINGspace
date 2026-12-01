# Deskspace desktop application interface

Deskspace is one GNOME Shell extension package containing two cooperating processes:
the Shell frontend and its GTK4 desktop application under `app/`. Install Deskspace from
GNOME Extensions, disable competing desktop-icons extensions, then enable Deskspace.
No separate application installer is required.

## Build and source installation

`./export-zip.sh --replace` produces only `deskspace@stevenjaycohen.com.zip`.
`./local_install.sh` builds a staged copy of that same layout and installs it for the
current user after checking ownership fingerprints. Disable Deskspace first, then log out
and back in before enabling the update. User data, settings, customized descriptors, and
previously installed standalone backends are preserved. There are no app-only or
extension-only Meson modes. A staged build is documented in CONTRIBUTING.md.

The extension directory contains `backend.json`, `backendProtocol.js`, `app/`, `schemas/`,
and `locale/`. The application resolves icons, CSS, thumbnail helpers, translations, and
schemas relative to its bundled code path. The upload contains schema XML; GNOME Extensions
compiles its private cache. Source installs compile that cache at installation. Both
processes retain schema `org.gnome.shell.extensions.deskspace` and dconf path
`/org/gnome/shell/extensions/deskspace/`, so settings retain their values.
GNOME Extensions preferences imports `app/prefswindow.js` using the extension path and
uses the extension's settings, independently of the desktop subprocess.

## Discovery and compatibility

Discovery checks only the calling extension's directory. XDG data directories are never
searched for a backend, even if an obsolete standalone application remains installed.
Interface version **2** retains the manifest check against partial or mixed updates:

```json
{
  "interface_version": 2,
  "application_id": "com.stevenjaycohen.deskspace",
  "entry_point": "app/deskspace.js"
}
```

Version 2 identifies the primary surface by its **Deskspace** title; secondary-monitor
window titles remain protocol identifiers. The extension UUID remains
`deskspace@stevenjaycohen.com`. Change `backendProtocol.js` and `backend.json` together
when changing the interface. The manifest and executable are checked asynchronously
with cancellation before launching:

```text
<extension-path>/app/deskspace.js -E -P <extension-path>/app --extension-interface 2
```

The backend checks the interface before starting GTK windows. A mismatch exits with
status **78**. Interface and interpreter failures (126/127), and any exit before
startup acknowledgement or the first owned surface, stop automatic relaunch and produce
a meaningful error. This includes a clean exit or termination by the startup watchdog;
turn Deskspace off and on to retry after fixing the cause. Missing GI runtime libraries
therefore do not cause a retry loop.
Ordinary crashes after successful startup retain the existing bounded restart behavior.
Disabling cancels discovery/registration and terminates the owned subprocess.

## Application identity

The GTK application retains `com.stevenjaycohen.deskspace` as its GApplication/D-Bus
identity. Each desktop surface advertises `org.gnome.Nautilus` through GTK's Wayland
toplevel API after mapping, so Shell groups Desktop with Files without changing the
process's bus identity. This presentation identity never establishes window ownership;
the authenticated Wayland subprocess remains authoritative. Browser detection excludes
owned desktop surfaces, and Files remains visible in the dock.

The bundled `com.stevenjaycohen.deskspace.desktop` remains the backend's descriptor.
Before launching, the extension copies it exclusively into the
user's XDG applications directory. It never overwrites an existing descriptor, including
a customized standalone descriptor, and never removes a prior backend. Registration
waits for Shell's application cache before launching GTK. Disable cancels this wait; a ten-second timeout reports an
error without launching or retrying. No root access, desktop-database
command, background service, or independent application installation is required.

## Upstream packaging reference

Reviewed GTK4 DING's actual implementation:

- [meson.build](https://github.com/X00LA/desktop-icons-ng/blob/main/meson.build) installs
  `app/`, `utils/`, and `dependencies/` inside the extension.
- [scripts/export-zip.sh](https://github.com/X00LA/desktop-icons-ng/blob/main/scripts/export-zip.sh)
  gathers modules, resources, translations, and schema XML into one ZIP, excluding the schema cache.
- [dingManager.js](https://github.com/X00LA/desktop-icons-ng/blob/main/dingManager.js) launches
  `this.path/app/adw-ding.js` through a Wayland client, monitors completion, bounds crash
  restarts, and cancels/signals the process on disable. `extension.js` delegates its lifecycle.
- [data/meson.build](https://github.com/X00LA/desktop-icons-ng/blob/main/data/meson.build)
  installs a desktop descriptor outside the extension for source installs and embeds data
  in a GResource under `app/`. The ZIP exporter gathers the extension payload separately.
  A separate process therefore does not imply a separate installation package.

Deskspace needs no new vendored dependencies or GResource conversion: its existing ESM
modules, SVGs, CSS, and gettext files are packaged directly in the unified layout.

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
identity, preferences, and file-operation interfaces remain unchanged by this packaging transition.
Disabling the extension cancels pending discovery and terminates its owned application;
the bundled application files remain available for the next enable.
