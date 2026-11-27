# DINGspace

## Why DINGspace?

We forked [Desktop Icons NG (DING)](https://gitlab.com/rastersoft/desktop-icons-ng)
by Sergio Costas to promote the Desktop to a complete GNOME workspace—hence **DINGspace**.
Instead of appearing behind every workspace, your files, folders, and desktop icons have
their own place: **workspace 1**. You visit the Desktop, work there, and switch away from it
just as you would any other workspace.

DINGspace preserves DING's spatial icon layout and file-management features. It changes
where the Desktop lives and adds optional features that help applications and workspaces
fit that model.

## The Desktop as a workspace

The primary desktop window appears as **Desktop** in GNOME's normal Alt-Tab application
switcher. Selecting it returns to workspace 1. The window fills the desktop work area and
stays below applications; it does not enter GNOME fullscreen mode. With GNOME's native
current-workspace-only switcher option enabled, cross-workspace Alt-Tab entries are filtered
by GNOME; DINGspace does not override that option.

Desktop icons and surfaces remain on workspace 1 when you switch away. The primary surface
keeps that workspace occupied even with no ordinary applications. Other workspaces keep
their dynamic or fixed configuration. DINGspace does not change global workspace settings.
Applications can still open on the Desktop workspace and sit above its icons. With the
optional window-management feature enabled, maximized and fullscreen applications get
separate workspaces, while restored windows regroup. Ordinary windows can share a workspace,
including the Desktop. Desktop is also a selectable window in Activities Overview, using
GNOME's normal layout and activation behavior.

In Activities Overview, the desktop window paints its configured wallpaper as an opaque
background, so GNOME scales the background and icons together as one native window preview.
Rounded corners and a subtle shadow distinguish it from the workspace wallpaper, without
an outline or separate Shell decoration actor. GNOME's close button and focus behavior
remain unchanged. Static local wallpaper images support zoom, scaled, stretched, centered,
and tiled placement. Missing images, XML slideshows, unsupported modes such as spanned, and
the no-picture setting use the configured solid primary background color instead. The dark
wallpaper is selected when libadwaita is in dark mode. Wallpaper and theme changes are observed.
Leaving Overview restores the normal transparent desktop window; other previews are untouched.

## DING's desktop features

The fork retains DING's desktop functionality:

* Drag'n'Drop, both inside the desktop, between desktop and applications, and nautilus windows
* Allows to use "Open with..." option with several files
* When hovering or clicking on an icon with a name too large to fit, it shows the full name
* Doesn't hang the compositor when there is too much activity in the desktop folder
* Manual spatial positioning and persistent file metadata
* Files, folders, launchers, Home, Trash, mounted drives, and network locations
* The existing opposite-side placement option for drives and special locations
* Thumbnails, context menus, file operations, and multi-monitor grids

## Requirements

* Debian Testing, GNOME Shell 51, Wayland
* Nautilus (the Debian package requires version 50 or later)
* File-roller >= 3.38 or Gnome AutoAr (including gir1.2 files)
* Desktop folder already created

## Manual installation

The easiest way of installing DINGspace is to run the `local_install.sh` script. It performs the build steps
specified in the next section.

DINGspace **replaces DING as the active desktop extension**. Disable original DING before
enabling DINGspace; leaving both enabled would produce two desktop applications. Neither
the installer nor the extension automatically changes another extension's enabled state.
The original DING files and settings are retained for switching back.

```bash
./local_install.sh
gnome-extensions disable ding@rastersoft.com
gnome-extensions enable dingspace@stevenjaycohen.com
```

A newly installed extension may require logging out and back in before Shell discovers it.
The UUID is `dingspace@stevenjaycohen.com`; the application and D-Bus namespace is
`com.stevenjaycohen.dingspace`, and settings use `org.gnome.shell.extensions.dingspace`.
Install and refresh scripts target DINGspace only. Existing icon position metadata remains
on the same desktop files. Preferences use a separate schema and start with DING's defaults;
there is no automatic migration or modification of original DING's settings.

## Workspace and attention preferences

All four switches default to **on** and can be changed independently in DINGspace's preferences.

| Preference | What it does |
| --- | --- |
| **Start on Desktop** | Opens the Desktop workspace at login or extension enable. Turn it off to start in Activities Overview instead. |
| **Move maximized and fullscreen windows to workspaces** | Separates maximized and fullscreen applications into workspaces and regroups them when restored. |
| **Show Overview on empty workspaces** | Opens Activities Overview when you enter an empty workspace or its last window leaves. The Desktop workspace stays occupied by Desktop. |
| **Use system bell for “Window is ready” alerts** | Replaces the attention banner with the system bell, keeping the notification in the list without switching workspaces or taking focus. |

**Start on Desktop** defaults to **on**. After the primary Desktop surface first maps at login
or extension enable, it activates workspace 1 and leaves Overview. With this switch off,
DINGspace opens Overview instead. It does not move application windows. Changing the switch
does not interrupt the current view; it applies at the next login or extension enable, and
application restarts or later monitor-window recreation do not reset the view. The settings
key is `start-on-desktop`.

The two workspace-management switches take effect immediately without restarting the
desktop application:

* **Move maximized and fullscreen windows to workspaces** separates these applications into
  workspaces and regroups them when restored. It respects monitor configuration, allows a
  startup grace period, and defers changes while Overview is open. Normal windows are not separated just
  because they open. The Desktop surface cannot trigger separation, but counts as an occupied
  workspace when deciding where applications should go.
* **Show Overview on empty workspaces** opens Activities Overview when entering an empty
  workspace or when its last window leaves. The Desktop window makes workspace 1 occupied,
  so this does not open Overview over the Desktop.

The settings keys are `maximize-windows-to-workspace` and `overview-on-empty-workspace`,
under `org.gnome.shell.extensions.dingspace`. Turning a behavior off disconnects its handlers
and cancels pending callbacks; it does not undo window placements already made. Turning it
back on starts fresh tracking. Changing either preference leaves icon placement unchanged.

The attention switch is **Use system bell for “Window is ready” alerts**, also **on by default**.
Its description is “Play the system bell instead of showing a banner. Keep the notification
in the notification list.” Its settings key is `window-attention-system-bell`.

When enabled, GNOME still creates its ordinary window-attention notification. DINGspace
lowers only that notification's urgency before a banner is requested, keeping it unread in
the notification list, and requests the `bell-window-system` sound through Mutter's native
sound player. The application stays in place and does not take focus. Clicking its retained
notification still uses GNOME's normal activation behavior. GNOME may remove the entry when
the window gains focus or clears its attention request, just as it normally does; this is
the notification list, not a permanent history archive.

The two attention signals for one window are coalesced into one bell until the window gains
focus or both attention flags clear. The existing system audible-bell preference and the
application's notification sound policy are honoured: when either disables sound, the
normal banner is retained instead. Ordinary application notifications
and critical alerts are unchanged. Turning the switch off restores normal future banners;
it does not replay or delete earlier list entries. If a sound request throws an error, the
normal banner is kept as a fallback.

The attention feature does not disconnect Shell's attention handlers, block signal IDs,
override methods, or change focus. It observes
`source-added` and `notification-added`. There is one narrowly isolated GNOME 51 adapter in
`windowAttentionBell.js`: recognising Shell's non-exported `WindowAttentionSource` and its
`_window` reference. If that contract is unavailable, the normal banner is left intact and a
diagnostic is logged. Future GNOME versions need review of this adapter.

## Internal architecture

The code is divided in two parts: a classic Gtk4 program that manages the whole desktop, and a little
extension (principally 'extension.js', 'visibleArea.js', 'emulateX11WindowType.js',
'workspaceBehaviors.js', 'maximizeWorkspace.js', and 'windowAttentionBell.js') that have these roles:

* Launch the desktop program at startup, relaunch it if it dies, and kill it if the extension is disabled
* Identify its own desktop windows, bind them to workspace 1, and keep them below applications
* Detect changes in the desktop/monitors geometry and notify the main desktop program of them
* Start and stop the two optional workspace behaviors according to preferences
* Optionally replace window-attention banners with a bell while retaining their list entries
* Notify the desktop program when Overview opens so it can paint an opaque wallpaper background

These two last items are paramount in Wayland systems, because there an application can neither set its
role as freely as in X11, nor get that information.

Of course, to avoid breaking the security model of Wayland, it is paramount to ensure that no other
program can pose as DING. In old versions, the process for identifying the window was quite convoluted,
passing an UUID through STDIN and putting it in the window title. But since Gnome Shell 3.38 there is
a new API that allows to check whether a window belongs to an specific process launched from an
extension, which makes the code much cleaner and straightforward.

The extension uses `Meta.WaylandClient` ownership checks before recognizing any desktop
window by title. Other applications cannot opt into its handling by using the same title.
Auxiliary DING dialogs retain the upstream title-flag handling.

Mutter 51 marks `DESKTOP` windows always-sticky; `unstick()` only clears requested
stickiness. Shell also clones `DESKTOP` windows into every workspace's transition
background. DINGspace therefore uses `NORMAL` windows with native workspace membership,
lowers only its own surfaces, repairs attempted moves/minimization/maximization, and leaves
the primary surface in normal window lists. This preserves desktop positioning and stacking
by managing these particular windows rather than using Mutter's inherently sticky desktop
layer. No Shell methods or workspace manager are replaced.

The primary surface keeps workspace 1 occupied in Shell's dynamic tracker. Shell's public
`keepWorkspaceAlive()` provides a 10-second grace period during application startup,
window recreation, and process restarts. Repeated launch attempts renew that grace period.
If another extension explicitly reorders workspaces, only DINGspace's surfaces follow the
new first workspace; DINGspace does not reorder application workspaces itself.

When workspaces are limited to the primary monitor, Mutter also makes secondary-monitor
windows implicitly sticky. DINGspace immediately inhibits mapping of those entire surfaces
on departure, then sends the active-workspace state over its existing D-Bus connection.
GTK unmaps the secondary toplevels while retaining their grids, file items, and icon positions.
Returning remaps the same GTK windows. This avoids leaving invisible sticky MetaWindows in
other workspaces' window counts. The primary surface stays mapped on its own workspace,
ready for native Alt-Tab activation. No timer polls workspace state.

The relevant GNOME 51 sources are Mutter's
[window handling](https://gitlab.gnome.org/GNOME/mutter/-/blob/gnome-51/src/core/window.c)
and Shell's [workspace tracker](https://gitlab.gnome.org/GNOME/gnome-shell/-/blob/gnome-51/js/ui/windowManager.js),
[transition backgrounds](https://gitlab.gnome.org/GNOME/gnome-shell/-/blob/gnome-51/js/ui/workspaceAnimation.js),
and [application tracking](https://gitlab.gnome.org/GNOME/gnome-shell/-/blob/gnome-51/src/shell-window-tracker.c).

`overviewStyle.js` relays Overview visibility over the existing D-Bus action group and
adds a subtle shadow to DINGspace's existing native window previews while Overview is open.
It restores their previous styling and disconnects its actor-tree observers on exit.
The GTK application adds or removes an `overview-background` CSS class on its own desktop
windows. `app/overviewBackground.js` uses the existing GNOME background settings to supply
the opaque image or solid color. Native GNOME preview rendering handles bounds, scaling,
and clipping; no preview actors, geometry constraints, or Shell method overrides are added.
The visibility and background-setting signal handlers are disconnected when disabled or
when the desktop application exits.

## Launching the Desktop Icons application stand-alone

It is possible to launch the desktop icons application in stand-alone mode to do debugging and
testing, but it uses opaque application windows instead of workspace-bound desktop surfaces.
To do so, run `./app/ding.js -P ./app` from the repository directory. If it can't
find the schemas file, just enter the 'schemas' folder and type 'glib-compile-schemas .', and retry.

It accepts the following command line parameters:

* -P: specifies the working path. If not set, it will default to './', which means that all the other
files must be in the current path.
* -D: specifies a monitor. It is followed by another parameter in the form: X:Y:W:H:Z being each letter
      a number with, respectively:
  * X: the X coordinate of this monitor
  * Y: the Y coordinate of this monitor
  * W: the width in pixels of this monitor
  * H: the height in pixels of this monitor
  * Z: the zoom value for this monitor
  you can set several -D parameters in the same command line, one for each monitor. A single window
  will be created for each monitor. If no -D parameter is specified, it will create a single monitor
  with a size of 1280x720 pixels.
* -M: specifies which monitor is the primary index, to add there any new file icon.

## Build with Meson

The project uses a build system called [Meson](https://mesonbuild.com/). You can install
in most Linux distributions as "meson". You also need "ninja" and xgettext.

It's possible to read more information in the Meson docs to tweak the configuration if needed.

For a regular use and local development these are the steps to build the
project and install it:

```bash
meson setup --prefix="$HOME/.local/" --localedir=share/gnome-shell/extensions/dingspace@stevenjaycohen.com/locale .build
ninja -C .build install
```

It is strongly recommended to delete the destination folder
($HOME/.local/share/gnome-shell/extensions/dingspace@stevenjaycohen.com) before doing this, to ensure that no old
data is kept.

## Installing with Puppet

If you want to install it in several machines using puppet, you must first create an installation folder
in your local machine using:

```bash
mkdir install_folder
meson --prefix=`pwd`/install_folder --localedir=share/locale .build
ninja -C .build
ninja -C .build install
rm -f install_folder/share/glib-2.0/schemas/gschemas.compiled
```

The content of the `install_folder` folder is what you must copy in the destination computers at /usr. After
doing that, you must run in each computer `sudo glib-compile-schemas /usr/share/glib-2.0/schemas` to update
the schemas in the system.

## Export extension ZIP file for extensions.gnome.org

To create a ZIP file with the extension, just run:

```bash
./export-zip.sh
```

This creates `dingspace@stevenjaycohen.com.zip`. The exporter refuses to replace existing
build/staging directories or an existing ZIP. The ZIP includes `COPYING`, `README.md`,
and `com.stevenjaycohen.dingspace.desktop` for the **Desktop** application identity.
It includes the GSettings schema XML without the local build's `gschemas.compiled` cache.

The `app/` JavaScript files are required by DINGspace's separate GTK4 desktop application.
`extension.js` launches `app/ding.js` as a subprocess; that application loads its own modules.
These files are therefore not all reachable through imports from Shell's `extension.js` or
`prefs.js`. An import-reachability warning for them does not mean they can be removed or
imported into the Shell process.

Meson installs the application descriptor automatically. When DINGspace is installed through
extensions.gnome.org, it registers the bundled descriptor in the user's XDG applications
directory (normally `~/.local/share/applications/`) before launching its desktop process.
No separate installation command or administrator privileges are needed. DINGspace does
not overwrite an existing descriptor. The descriptor remains after disabling or uninstalling
DINGspace so cleanup cannot race an edit or package installation. It has `NoDisplay=true`,
so it does not appear in the application grid. After uninstalling, you can optionally remove
`~/.local/share/applications/com.stevenjaycohen.dingspace.desktop` (or the corresponding
`applications/` path under your custom `XDG_DATA_HOME`). If registration fails, the
desktop still starts, but GNOME may show its application ID rather than **Desktop** in Alt-Tab.

## Validation

Run the dependency-free model tests with Node's VM module support:

```bash
node --experimental-vm-modules --test tests/*.test.cjs
```

The tests execute the real window manager and grid visibility code with Mutter/Shell/GTK
substitutes. They cover ownership, workspace binding and reorder, secondary mapping,
stacking, native window-list membership, geometry, state repair, and cleanup. They do not
prove compositor timing, focus, transitions, or file operations in a graphical session.

Before using this as the everyday desktop, check in GNOME 51 Wayland:

| Scenario | Expected result |
| --- | --- |
| Login or enable | Desktop belongs to workspace 1; the optional maximize behavior observes its startup grace period |
| Workspace 2 and later | No desktop surfaces, focus, or sticky secondary desktop windows |
| Return to workspace 1 | All monitor grids return with icon positions intact |
| Alt-Tab to Desktop | Native activation returns to workspace 1 |
| Close the last application elsewhere | Normal dynamic pruning; Overview opens if the empty-workspace preference is on |
| Switch or swipe between application workspaces | No desktop leakage during or after transitions |
| Activities Overview | Desktop workspace remains accessible through ordinary GNOME behavior |
| Dynamic and fixed workspace modes | Workspace 1 persists; global settings remain unchanged |
| Multiple monitors, primary change, hotplug, scaling | Correct grids and positions; no orphaned surfaces |
| Disable/re-enable | Desktop process exits, handlers are disconnected, surfaces return on enable |
| Restart session | Desktop workspace and native Desktop app entry return |
| Drag-and-drop, menus, thumbnails, file operations, drives | Existing DING features still work |
| Each workspace preference off/on | Only that behavior stops/restarts; pending callbacks are cancelled on off |
| Maximized/fullscreen application restored | The restored window regroups with ordinary application windows |
| Window requests attention with system-bell preference on | One bell per attention episode, no pop-up, unread list entry retained |
| System-bell preference off | Normal future “Window is ready” banners |
| Other notifications or critical alerts | Unchanged notification behavior |
| Overview and wallpaper/theme changes | Desktop's native window preview has an opaque wallpaper or solid-color background, with no outline |
| Leave Overview | The Desktop window returns to its normal transparent background |
| Start on Desktop on/off | On opens workspace 1 outside Overview; off starts in Overview after the Desktop surface maps |

DINGspace has been tested on GNOME 51 / Wayland. The scenarios above remain a regression checklist for subsequent releases.

## Upstream maintenance

This repository preserves DING's history and attribution. `origin` is DINGspace on GitHub;
`upstream` remains `https://gitlab.com/rastersoft/desktop-icons-ng.git`. Licensing and original
copyright notices are retained. The `ding` translation domain is intentionally retained for
the existing catalogs. Workspace handling is concentrated in `emulateX11WindowType.js`, with
a small D-Bus visibility addition in the existing extension and GTK application. Future
upstream updates need particular review in those files and the identity/packaging files.

## .desktop files limitations

To guarantee security, .desktop files can only be launched when several requisites are fullfilled:

* the desktop folder (the folder that contains the desktop files) is writable ONLY by the user
* the .desktop file (the launcher) is writable ONLY by the user
* the .desktop file has been manually enabled by right-clicking on it and selecting "Allow Launching"

If any of these items is false, .desktop files won't work.

## Source code and contacting the author

Sergio Costas  
<https://gitlab.com/rastersoft/desktop-icons-ng>  
<rastersoft@gmail.com>  

## Acknowledgments and feature inspiration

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
