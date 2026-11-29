# DINGspace

**Your desktop deserves its own workspace.**

DINGspace puts your files, folders, and desktop icons on **workspace 1** instead of showing them behind every workspace. Arrange your desktop the way you like, switch to other workspaces when you need them, and come back to your desktop when you're ready.

DINGspace is based on [Desktop Icons NG (DING)](https://gitlab.com/rastersoft/desktop-icons-ng) by Sergio Costas. It keeps DING's familiar desktop features and gives them a workspace of their own.

## What you can do

- **Keep a dedicated desktop.** Workspace 1 holds your icons; other workspaces stay clear.
- **Return easily.** Choose **Desktop** in Alt-Tab or Activities Overview to return to your desktop workspace. If you have set Alt-Tab to show only the current workspace, use Overview or your workspace shortcuts instead.
- **Arrange files where you want them.** Icon positions stay in place as you move between workspaces.
- **Manage files on the desktop.** Drag and drop files, open folders, use context menus, see thumbnails, and work with multiple selected files.
- **Browse from Desktop.** Your first Files window opens on workspace 1. Make it bigger or smaller without being sent to another workspace.
- **Keep useful locations close.** Show Home, Trash, external drives, and network locations, including DING's option to place drives on the opposite side of the desktop.
- **Use multiple monitors.** DINGspace manages desktop icons across your displays.
- **See your desktop in Overview.** The desktop appears as a normal window preview with its background and icons together.

You can still open applications on the desktop workspace. They appear above your icons, as you'd expect.

You can return to Desktop with Alt-Tab, Activities Overview, or your usual workspace
shortcuts. By default, Desktop does not add an extra icon to the dock.

## Files feels at home on Desktop

Files is a way to explore your folders from Desktop. **If no Files windows are open,
opening Files takes you to workspace 1 and opens your first window there.** DINGspace
waits until you open Files yourself; it does not open a window for you at login.

Want more room to browse? Maximize Files or make it fullscreen. **You stay on the same
workspace.** Make the window smaller again, and you are still there. Browsing your folders
does not need to take you away from Desktop.

Already have Files open? Your windows stay where you left them. Choose a Files window in
Alt-Tab or Activities Overview to return to it. If that window is on Desktop, you are back
on workspace 1, with your desktop icons close at hand.

You can still move a Files window to another workspace, or open an additional window
alongside your work. Maximizing or restoring it keeps it on that workspace too. When you
close every Files window, the next one you open starts back on Desktop.

Other applications still get their own workspaces when maximized or fullscreened if you
have that option enabled. Your Files windows stay where you put them.

## Install

### From GNOME Extensions

DINGspace has two parts: the desktop application draws your icons, and the GNOME
extension gives Desktop its workspace. **Install both parts.** The extension download
alone does not include the desktop application.

1. Download `dingspace-desktop.tar.gz` from this repository. Extract it into an empty
   folder, open a terminal in that folder, and run `python3 install.py`. This installs
   the desktop application for your user account.
2. Install the extension through [extensions.gnome.org](https://extensions.gnome.org/).
3. Turn off Desktop Icons NG (DING), if you use it, then turn on DINGspace.

When updating from an older DINGspace that included the application, turn DINGspace
off before installing. Log out and back in after the update so GNOME loads the new code.
If the installer finds files it does not recognize, it stops and explains the problem;
it does not overwrite them.

If you already use Desktop Icons NG (DING), **turn it off before turning DINGspace on** in GNOME Extensions. This keeps the two extensions from drawing desktop icons at the same time.

DING stays installed, and it keeps its own settings. Desktop files and their saved icon
positions are shared, so arranging icons in either extension can affect their positions
when you switch back.

A newly installed extension might require you to log out and back in before GNOME recognizes it.

### From GitHub

For installation from this repository, follow the [source installation instructions](CONTRIBUTING.md#install-from-source).

## Preferences

Right-click Desktop and choose **Desktop Settings**, or open DINGspace's preferences in
GNOME Extensions. The settings window has two columns: desktop and workspace options on
the left, and desktop icons and Files options on the right.

| Setting | What it does |
| --- | --- |
| **Start on Desktop** | Start on workspace 1. Turn this off to start in Activities Overview instead. |
| **Open Files on Desktop** | Open your first Files window on workspace 1. Turn this off to let Files open in the usual place. |
| **Hide Desktop from the dock** | Keep the dock clear while Desktop remains available in Alt-Tab and Overview. Turn this off to show its dock icon. |
| **Desktop fade (seconds)** | Choose how gently Desktop appears: 0 to 5 seconds, in 0.1-second steps. The default is 2.5 seconds. Set it to 0 to turn the fade off and use GNOME's usual window-opening effect. |
| **Keep Files on its current workspace** | Keep Files where you put it when you make its window bigger or smaller. Turn this off to let it follow the window workspace option below. |
| **Show Overview on empty workspaces** | Open Activities Overview on the empty workspace you enter, or when its last window leaves. |
| **Move maximized and fullscreen windows to workspaces** | Give other apps their own workspaces when you make them fill the screen. Bring them back together when you make them smaller. Files stays where you put it. |
| **Use system bell for “Window is ready” alerts** | Play the system bell instead of a “Window is ready” popup. You stay with the app you are using. |

**All seven switches are on by default, and the fade starts at 2.5 seconds.** You can change each option independently.

Most changes take effect straight away. **Start on Desktop** applies the next time you log in or turn DINGspace off and back on.

The Files switches affect what happens next; they do not move windows you already have
open. The fade applies when a desktop surface next appears and respects GNOME's system
animation setting. It does not change how long GNOME or the desktop application takes to start.

With the bell option on, the notification stays in GNOME's notification list so you can click it later. GNOME may clear it once you switch to that window or the app no longer needs your attention. When sounds are turned off, the usual popup appears instead. Other notifications work as usual.

## Compatibility

DINGspace is made for **GNOME Shell 51 on Wayland** and has been tested on **Debian Testing**.

You'll also need:

- GNOME Files (Nautilus) for browsing and working with files
- The separate DINGspace desktop application, GJS, GTK 4, and libadwaita
- File Roller or GNOME AutoAr for working with archives
- A Desktop folder in your home folder

The [contributor guide](CONTRIBUTING.md#runtime-requirements) lists the package requirements for manual installations.

## Frequently asked questions

**Will my desktop icons appear on every workspace?**

No. Your desktop is on workspace 1. Other workspaces are for your applications.

**Can I use the desktop alongside normal application windows?**

Yes. You can place regular applications on workspace 1; their windows appear above the desktop.

**What happens to my existing DING setup?**

DING stays installed, and your icons keep their saved positions. DINGspace has its own preferences, so you can choose its settings without changing DING's.

**Will DINGspace change how GNOME manages workspaces?**

Desktop keeps workspace 1 available. GNOME continues adding and removing other workspaces as usual, or keeps your fixed set if that is what you use. You can turn off the extra workspace options in DINGspace's preferences.

**Why doesn't Alt-Tab always show Desktop?**

If GNOME is configured to show only windows from the current workspace, it won't display windows from other workspaces, including Desktop. DINGspace respects that preference.

**What happens if I disable DINGspace?**

Your desktop icons disappear while DINGspace is off. Your files stay where they are, and Files keeps working normally. Turn DINGspace back on to bring your desktop icons back.

**Why does DINGspace say the desktop application is missing or incompatible?**

Install the matching desktop application before enabling the extension. DINGspace checks
that the two parts can work together and tells you if something is missing. After
installing or repairing the application, turn DINGspace off and back on. It does not
download software or keep trying to launch a broken installation.

## For developers and contributors

See [CONTRIBUTING.md](CONTRIBUTING.md) for build instructions, tests, packaging, and technical notes.

## Credits and license

DINGspace is a fork of [Desktop Icons NG (DING)](https://gitlab.com/rastersoft/desktop-icons-ng), created by **Sergio Costas**, based on earlier desktop-icons work by Carlos Soriano. The fork retains upstream history, copyrights, and attribution.

Licensed under the GNU General Public License; see [COPYING](COPYING). Contributions and issue reports are welcome through this repository.

## Acknowledgments and feature inspiration

Beyond its foundation in DING, DINGspace's optional features draw on these extensions:

* [Maximize Window Into New Workspace](https://github.com/kyledross/gnome-shell-extension-maximize-to-empty-workspace)
  by kyledross inspired giving apps their own workspaces when they fill the screen and
  bringing their windows back together when made smaller. DINGspace also adapts code from
  this extension, with its original license notice preserved.
* [Overview on empty workspace](https://github.com/fthx/overview-on-empty-workspace)
  by fthx inspired opening Activities Overview when a workspace becomes empty.
* **Window Is Ready – Notification Remover** by nunofarruca inspired a quieter way for apps
  to ask for attention. DINGspace uses the system bell, keeps the notification available,
  and lets you carry on with your current app.

These features are built into DINGspace and have their own preference switches; installing
the original extensions is not required. Their authors deserve credit for the ideas and,
where adapted, the code that helped shape DINGspace. More details are in the
[contributor guide](CONTRIBUTING.md#feature-origins-and-licensing).
