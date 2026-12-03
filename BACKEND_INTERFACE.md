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

A normal click on Files in the native dash explicitly focuses the authenticated
primary Desktop window on workspace 1, including when browser windows are open.
`FilesDockActivation` runs after the icon's default click handler: Shell's generic
app activation can otherwise select the sticky, inhibited metadata helper on the
current workspace. Ctrl-click and middle-click keep their native behavior.
The adapter watches GNOME 51's dash delegates, disconnecting its hooks
when an icon is removed or the extension is disabled. Other application icons
receive no hooks.

The Files dock menu's New Window action is labeled **New Window Here**. Its
activation captures the current workspace and opens a normal Home browser through
Nautilus's GTK application interface. `openFilesWindow()` reuses the helper's bus
owner and exported-window-path checks without enabling a hidden window. Once the
identified browser maps, Shell unmaximizes it, places it on the captured workspace
and focuses it. Existing browser windows keep their state.

The dock controller marks maps that arrive during an explicit request with a
temporary placement decision. The optional first-browser and maximize policies
wait for that decision; only the identified Here window bypasses their initial
placement. Other windows resume their existing policy after identification.
Repeated Here requests are serialized. GNOME's InjectionManager restores each
menu item's activation method, and its label is restored on removal or disable.
Disabling cancels pending lookup/map waits and prevents late placement, while a
browser already requested by the user remains open. Method, signal and timer
cleanup are covered by model and native tests.

The bundled `com.stevenjaycohen.deskspace.desktop` remains the backend's descriptor.
Before launching, the extension copies it exclusively into the
user's XDG applications directory. It never overwrites an existing descriptor, including
a customized standalone descriptor, and never removes a prior backend. Registration
waits for Shell's application cache before launching GTK. Disable cancels this wait; a ten-second timeout reports an
error without launching or retrying. No root access, desktop-database
command, background service, or independent application installation is required.

## Why Files keeps a hidden Desktop window

Nautilus 51 chooses an external drop's default action using filesystem and deletion
metadata from its own file cache. If it hasn't loaded the source file, a drag from
Desktop into a Files browser can copy even when both folders are on the same disk.
Deskspace already supplies the file URIs and GTK file list; adding those formats
doesn't populate Nautilus's cache. In our native test, two successful metadata-only
`SearchProvider2.GetResultMetas` requests still left the next drag copying. Keeping
the Desktop directory open in Files made that same drag move.

`filesMetadataWindow.js` keeps one Files window open to Desktop as a cache-warming
workaround. Nautilus's normal directory monitoring keeps its file information live.
The helper is hidden from the switchers and Overview, and its mapped surface is
inhibited. It is sticky so Shell doesn't retain workspaces for it; Deskspace's
workspace policies explicitly exclude the identified helper from their window
counts. Deskspace's authenticated GTK subprocess still draws the
desktop icons. Actual transfers still use Nautilus's existing file-operation APIs.

The Shell frontend opens the helper through `org.gtk.Application.Open` with the
`new-window` hint. It compares exported GTK window paths before and after the
request. If a browser opens concurrently, it waits for `OpenWindowsWithLocations`
and accepts only the single new window showing Desktop. It also matches the window's unique bus
name: an application ID, title, or reused path alone isn't enough to identify it.
If concurrent window creation makes the result ambiguous, it leaves all those
windows untouched and logs a warning. Desktop remains available, but the outgoing
move default may need a disable/re-enable to recover in that case.

Disable closes only the identified helper through its window's `close-current-view`
action. An Open request that Files has already received can't be retracted: if
disable interrupts it, bounded cleanup finishes identifying and closing that window.
Calls stay pinned to the original bus owner, so a restarted Nautilus instance cannot
receive cleanup meant for its predecessor. The owner watch is removed on disable;
while enabled, a new Files bus owner causes the helper to be recreated. If Quit
closes its windows but leaves the service alive, opening a browser restores the
helper through the map signal instead. A failed
close restores the helper's visibility so it doesn't leave an inaccessible window.

Drops onto Deskspace's background and folder icons asynchronously check filesystem
identity and whether the source can be deleted. They prefer Move on the same
filesystem and Copy otherwise, leaving Ctrl/Shift negotiation to GTK and Wayland.
The drop handler honors that negotiated choice instead of overriding Ctrl-copy.
The target owns the complete Nautilus D-Bus operation, including source removal;
it doesn't ask the drag source to delete files before that operation finishes.

This workaround depends on Nautilus's exported GTK window paths and close action,
as well as Shell's skip-taskbar filtering and mapping inhibition. Recheck those
contracts when porting GNOME. The native tests check real file contents and source
removal, not just the drag cursor. Physical input, cross-disk transfers, and normal
login/logout remain manual checks; see `tests/VALIDATION.md`.

Current GTK4 DING was inspected at commit
[`7e0b552`](https://github.com/X00LA/desktop-icons-ng/blob/7e0b5520d437acdd3cb592143a6f5f1c953c4629/app/desktopGrid.js#L1907).
Its outgoing source offers URI-based formats without this helper. Testing those
formats in Deskspace's disposable installation reproduced the same Nautilus 51
copy default. This was a source comparison and targeted experiment, not a live
test of the complete upstream extension. Nautilus's decision is implemented in
[`nautilus-dnd.c`](https://github.com/GNOME/nautilus/blob/51.0.1/src/nautilus-dnd.c#L161).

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
