# DINGspace

**Your desktop deserves its own workspace.**

DINGspace puts your files, folders, and desktop icons on **workspace 1** instead of showing them behind every workspace. Arrange your desktop the way you like, switch to other workspaces when you need them, and come back to your desktop when you're ready.

DINGspace is based on [Desktop Icons NG (DING)](https://gitlab.com/rastersoft/desktop-icons-ng) by Sergio Costas. It retains DING's desktop file-management features while making the desktop a workspace of its own.

## What you can do

- **Keep a dedicated desktop.** Workspace 1 holds your icons; other workspaces stay clear.
- **Return easily.** Choose **Desktop** in Alt-Tab or Activities Overview to return to your desktop workspace. GNOME's own Alt-Tab filtering settings still apply.
- **Arrange files where you want them.** Icon positions stay in place as you move between workspaces.
- **Manage files on the desktop.** Drag and drop files, open folders, use context menus, see thumbnails, and work with multiple selected files.
- **Keep useful locations close.** Show Home, Trash, external drives, and network locations, including DING's option to place drives on the opposite side of the desktop.
- **Use multiple monitors.** DINGspace manages desktop icons across your displays.
- **See your desktop in Overview.** The desktop appears as a normal window preview with its background and icons together.

You can still open applications on the desktop workspace. They appear above your icons, as you'd expect.

Desktop stays available in Alt-Tab and Activities Overview, but its running icon is hidden
from GNOME's dock. This uses a small GNOME 51 dash adapter; it does not change Files or
Desktop's application identity. The adapter restores icon visibility when disabled.

## Install

### From GNOME Extensions

Once DINGspace is published, install it through [extensions.gnome.org](https://extensions.gnome.org/).

**Important:** DINGspace replaces DING as your *active* desktop-icons extension. **Disable Desktop Icons NG (DING) before enabling DINGspace.** Running both at once can create two desktop surfaces.

DINGspace doesn't remove DING, change DING's settings, or erase your icon-position metadata. You can switch back if you prefer.

A newly installed extension might require you to log out and back in before GNOME recognizes it.

### From the source repository

If you're installing before the GNOME Extensions listing is available, clone this repository and run:

```bash
./local_install.sh
gnome-extensions disable ding@rastersoft.com
gnome-extensions enable dingspace@stevenjaycohen.com
```

Run these commands from the repository directory. Disable DING first if it is currently running. DINGspace's settings are separate from DING's, so existing DING preferences are not imported automatically.

## Preferences

Open **DINGspace's preferences** in GNOME Extensions to choose how your desktop and workspaces behave.

| Setting | What it does |
| --- | --- |
| **Start on Desktop** | Start on workspace 1. Turn this off to start in Activities Overview instead. |
| **Move maximized and fullscreen windows to workspaces** | Give maximized and fullscreen applications their own workspaces, then regroup them when restored. |
| **Show Overview on empty workspaces** | Open Activities Overview when you enter an empty workspace or the last application leaves it. |
| **Use system bell for “Window is ready” alerts** | Play a bell rather than showing an attention banner, without switching workspaces or taking focus. |

**All four options are enabled by default.** You can turn off any of them independently.

Changes to the two workspace-behavior options and the attention-bell option take effect immediately. **Start on Desktop** takes effect the next time the extension starts.

The bell option keeps GNOME's window-attention notification in the notification list, where you can still select it. GNOME may remove the entry when the window gains focus or no longer needs attention. If sounds are disabled, the normal banner appears instead. Other notifications are unaffected.

## Compatibility

DINGspace currently targets **GNOME Shell 51 on Wayland** and has been tested on **Debian Testing**.

You'll also need:

- Nautilus (Debian package version 50 or later)
- File Roller 3.38 or later, or GNOME AutoAr with its GObject introspection files
- An existing Desktop folder

Other GNOME versions and desktop environments aren't listed as supported.

## Frequently asked questions

**Will my desktop icons appear on every workspace?**

No. Your desktop is on workspace 1. Other workspaces are for your applications.

**Can I use the desktop alongside normal application windows?**

Yes. You can place regular applications on workspace 1; their windows appear above the desktop.

**What happens to my existing DING setup?**

DING remains installed. DINGspace preserves existing icon-position metadata, but starts with separate preference settings.

**Will DINGspace change how GNOME manages workspaces?**

The dedicated desktop occupies workspace 1. GNOME's dynamic or fixed workspace configuration stays as you set it. The additional window-management behaviors are optional.

**Why doesn't Alt-Tab always show Desktop?**

If GNOME is configured to show only windows from the current workspace, it won't display windows from other workspaces, including Desktop. DINGspace respects that preference.

**What happens if I disable DINGspace?**

Its desktop process stops and its workspace behaviors are turned off. Its automatically registered, hidden application descriptor remains in your user's applications directory; it doesn't appear in the app grid.

## For developers and contributors

DINGspace contains a GTK4 desktop application and a GNOME Shell extension. Unlike DING's standard desktop window behavior, DINGspace uses native workspace membership for its desktop surfaces so they stay on workspace 1. GNOME Shell manages the workspace, Alt-Tab, and Overview interactions; the GTK application provides the icons and file operations.

The extension checks that desktop windows belong to its own Wayland client. On multi-monitor setups, it hides secondary desktop surfaces when you leave workspace 1 and restores them when you return.

### Build and test locally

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
./export-zip.sh
```

The result is `dingspace@stevenjaycohen.com.zip`. The exporter won't overwrite an existing ZIP or build staging directory.

It includes the GSettings schema XML without the local build's `gschemas.compiled` cache.

The `app/` JavaScript files are required by DINGspace's separate GTK4 desktop application.
`extension.js` launches `app/ding.js` as a subprocess; that application loads its own modules.
These files are therefore not all reachable through imports from Shell's `extension.js` or
`prefs.js`. An import-reachability warning for them does not mean they can be removed or
imported into the Shell process.

### Application identity

DINGspace registers its bundled `com.stevenjaycohen.dingspace.desktop` entry automatically for installs from GNOME Extensions, so GNOME can identify the desktop in Alt-Tab. It never overwrites an existing entry. The entry remains after disabling or uninstalling DINGspace; if you uninstall, you may remove it manually from `~/.local/share/applications/` (or your custom `XDG_DATA_HOME/applications/` location).

### Desktop launcher security

To launch a `.desktop` file from your Desktop folder, the folder and launcher must be writable only by you, and you must enable **Allow Launching** from the launcher's right-click menu.

## Credits and license

DINGspace is a fork of [Desktop Icons NG (DING)](https://gitlab.com/rastersoft/desktop-icons-ng), created by **Sergio Costas**, based on earlier desktop-icons work by Carlos Soriano. The fork retains upstream history, copyrights, and attribution.

Licensed under the GNU General Public License; see [COPYING](COPYING). Contributions and issue reports are welcome through this repository.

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
