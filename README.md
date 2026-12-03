# Deskspace

**Your desktop and its icons deserve their own workspace!**

Your desktop is a place to work, not just a background behind your windows. Deskspace gives it **workspace 1**, with your files, folders, and icons arranged where you want them. Switch to other workspaces for your applications, then return to your desktop whenever you like.

Deskspace takes cues from both Finder and the Workspace Manager in NeXTSTEP and OPENSTEP: the desktop and file browser should feel like parts of the same place to work. In GNOME, Deskspace brings Desktop and Files together while keeping the workspace navigation you already know.

## What Deskspace does

- **Gives your desktop its own workspace.** Your icons stay on workspace 1 instead of appearing behind every workspace.
- **Makes the desktop easy to return to.** The desktop belongs to **Files** in Alt-Tab and Activities Overview, and you can always switch back to workspace 1 with your usual shortcuts.
- **Keeps Files close by.** Your first new GNOME Files browser window opens on the desktop workspace. You can maximize it without being moved away.
- **Makes room for other applications.** When you maximize or fullscreen an app, Deskspace can give it a workspace of its own. Restoring the window brings it back together with your other work.
- **Keeps familiar desktop features.** Arrange icons, drag and drop files, use context menus and thumbnails, and select multiple files. You can show Home, Trash, external drives, and network locations.
- **Works with multiple monitors.** Desktop icons stay associated with your desktop workspace across your displays.

You can also open ordinary application windows on workspace 1. They appear in front of your desktop icons, just as you would expect.

## Flowspace: a simpler Deskspace branch

**Flowspace** is the simpler `flowspace` branch of Deskspace, for smoother workflows with GNOME's regular desktop. It keeps just three optional behaviors:

- Move maximized and fullscreen applications into separate workspaces and regroup them when restored.
- Show Activities Overview on empty workspaces.
- Use the system bell for “Window is ready” alerts while keeping the notification available.

Flowspace leaves out Deskspace's desktop icons, dedicated desktop workspace, and Files integration. Each behavior has its own switch. Choose Flowspace if you want these workflow improvements without Deskspace's desktop; enable only one of the two extensions at a time.

## Install Deskspace

Deskspace isn't listed on GNOME Extensions yet, but you can install the ready-made ZIP. **You don't need to build anything from source.**

1. **[Download Deskspace](https://raw.githubusercontent.com/stevenjaycohen/deskspace/master/deskspace%40stevenjaycohen.com.zip)** and save the ZIP to your **Downloads** folder.
2. Open a terminal and run:

   ```bash
   gnome-extensions install --force "$HOME/Downloads/deskspace@stevenjaycohen.com.zip"
   ```

3. **Log out and back in.** Open the **Extensions** app, turn off any other extension that draws desktop icons, and enable **Deskspace**.

That's the complete installation. The ZIP includes the desktop application; there's no second package or installer. You can leave your previous desktop-icons extension installed, as long as it isn't enabled at the same time.

**Updating:** Download the latest ZIP and run the same command. The `--force` option replaces the previous installation. Log out and back in to load the new code; you don't need to disable Deskspace before installing an update.

Once Deskspace has a published GNOME Extensions listing, you'll also be able to install it directly from there.

Building from source? See [CONTRIBUTING.md](CONTRIBUTING.md#install-from-source).

## Using your desktop

### Switch back whenever you need it

In Activities Overview, your desktop appears on workspace 1 as a window belonging to **Files**, not as a separate Deskspace application. It shows your desktop background and icons together. Alt-Tab also groups the desktop with any Nautilus browser windows under **Files**.

Selecting **Files** in the dock brings you back to Desktop on workspace 1, even when browser windows are open. Choose **New Window Here** from Files' dock menu to open an unmaximized browser in your current workspace, alongside the app you're using. **Ctrl+N** on Desktop also opens a browser. Closing the last browser window leaves Desktop available under Files.

If GNOME's Alt-Tab setting shows only windows on the current workspace, the desktop may not appear in the switcher from another workspace. Use Activities Overview or your normal workspace shortcuts to reach workspace 1.

### Keep Files on your desktop workspace

When you open a **new Files browser window** and no browser windows are already open, Deskspace normally places it on workspace 1. **New Window Here** always uses your current workspace. The desktop window itself doesn't count as an open browser. Deskspace doesn't launch a visible browser automatically at login.

Maximize a Files browser window, make it fullscreen, or restore it: it stays on its current workspace. You can move a browser window elsewhere if you want, and any browser windows already open stay where you put them.

You can turn off automatic placement on workspace 1 and the separate option that keeps Files windows on their current workspaces.

### Use familiar Files shortcuts on Desktop

Files shortcuts work on Desktop where the action applies to desktop files and folders:

| Shortcut | On Desktop |
| --- | --- |
| **Ctrl+N** | Open a new Files browser window, even when another browser is already open. |
| **Ctrl+Shift+N** | Create a folder on Desktop. |
| **Ctrl+O** or **Enter** | Open the selected item. |
| **Ctrl+I** or **Alt+Enter** | Show properties for selected items. |
| **Ctrl+R** or **F5** | Refresh the desktop's files and icons. |
| **Ctrl+C / Ctrl+X / Ctrl+V** | Copy, cut, and paste desktop items. |
| **Ctrl+Z / Ctrl+Shift+Z** | Undo and redo file operations. |
| **Ctrl+A** | Select all desktop items. |
| **F2** | Rename the selected item. |
| **Delete / Shift+Delete** | Move selected items to Trash or delete them permanently. |
| **Ctrl+H** | Show or hide hidden files. |
| **Ctrl+F** | Find files on Desktop. |

Tab controls and the location bar are available in Files browser windows. Typing
normally on Desktop still searches its items by name.

### Give applications room to work

With the workspace option enabled, maximizing or fullscreening an application can place it on a separate workspace. Restore its window to bring it back alongside your other work.

When you close an application, Deskspace prefers another open application on an occupied workspace rather than taking you to an empty desktop. Closing the final application returns you to Deskspace automatically. Files is the exception: closing a browser window leaves navigation to GNOME instead of making Deskspace switch workspaces.

## A familiar desktop and file browser

Finder and NeXT's Workspace Manager are both influences on Deskspace's approach: your desktop and file browser belong together, and returning to either should feel natural.

Your desktop is a real, accessible GNOME workspace. GNOME presents the desktop window as part of **Files** in Alt-Tab and Activities Overview, and the Files icon remains in the dock even after you've closed the last browser window. Choose Files to return to Desktop; use **New Window Here** to browse folders where you're working. Other ways of opening Files can place the first browser on the desktop workspace, unless you've turned that option off.

GNOME still controls workspaces and Activities Overview, and Nautilus remains your file browser. Deskspace simply makes the desktop feel like somewhere you can leave, return to, and work from—not a backdrop you have to uncover.

## Make Deskspace your own

Right-click an empty area of your desktop and choose **Deskspace Settings**, or open Deskspace's preferences in GNOME Extensions.

The left column controls workspace behavior; the right column contains desktop icon and Files preferences.

| Workspace setting | What it changes |
| --- | --- |
| **Start on Deskspace** | Begin on workspace 1, or start in Activities Overview instead. |
| **Open Files on Deskspace** | Put your first Files window on workspace 1 when none are already open. |
| **Deskspace Fade In** | Fade Desktop in over 0.5 seconds. Turn off to use GNOME's normal window-opening effect. |
| **Keep Files on its current workspace** | Keep Files in place when you maximize, fullscreen, or restore its windows. |
| **Show Overview on empty workspaces** | Open Activities Overview when you arrive at an empty workspace or its last window leaves. |
| **Move maximized and fullscreen windows to workspaces** | Separate maximized applications into workspaces and regroup them when restored. |
| **Use system bell for “Window is ready” alerts** | Sound the system bell instead of showing an attention popup. |

All seven switches are on by default. You can turn each one off independently.

In the **desktop icons and Files** column, you can change icon size and arrangement, choose whether to show Home, Trash, and drives, and adjust options such as single- or double-click and hidden files. Some Files options are shared with GNOME Files.

Most settings apply right away. **Start on Deskspace** applies at your next login or extension enable. Files options affect new window behavior rather than relocating windows you already have open. The fade follows GNOME's animation settings.

If sounds are disabled, the normal “Window is ready” popup is used instead. Otherwise, its notification remains in GNOME's notification list so you can return to it later.

## Requirements

Deskspace is designed for **GNOME Shell 51 on Wayland** and has been tested on **Debian Testing**.

You will need GNOME Files (Nautilus), GJS, GTK 4, libadwaita, and the required GObject introspection libraries. Archive actions use File Roller or GNOME AutoAr. Your configured **Desktop** folder must exist; Deskspace uses GNOME's desktop-folder location.

For package-level details, see the [runtime requirements](CONTRIBUTING.md#runtime-requirements).

## Common questions

**Will desktop icons appear on every workspace?**

No. Workspace 1 is your desktop; other workspaces don't show its icons.

**Can I use regular applications on workspace 1?**

Yes. Their windows appear above the desktop, and you can work there normally.

**Does Deskspace change or delete my desktop files?**

Deskspace displays and manages the files in your existing Desktop folder. Turning off the extension hides the icons; it does **not** delete your files. Normal file actions—such as deleting or moving a file yourself—still work.

**Can I keep my previous desktop-icons extension?**

Yes. Leave it installed but disabled while Deskspace is running. Desktop icon positions may be shared through file metadata, so rearranging icons in one extension can affect their positions when you switch.

**Why isn't Deskspace a separate application in Alt-Tab or Activities Overview?**

The desktop window is grouped with **Files** rather than shown as a separate Deskspace app. In Alt-Tab, find it within Files. In Activities Overview, look for the **Deskspace** preview on workspace 1; its application identity is Files. If Alt-Tab shows only the current workspace, use Overview or your workspace shortcuts to return to your desktop.

**Will Deskspace take over all my workspaces?**

No. GNOME can continue managing dynamic workspaces, or use your existing fixed workspaces. You can disable Deskspace's extra workspace behaviors in Settings.

**What if Deskspace reports that its desktop application is missing or incompatible?**

Reinstall the Deskspace extension and check the [runtime requirements](CONTRIBUTING.md#runtime-requirements). Then disable and re-enable Deskspace. It won't repeatedly try to start an application it knows is broken.

## Developers and contributors

For source installation, building, testing, and technical documentation, see [CONTRIBUTING.md](CONTRIBUTING.md). Contributions and issue reports are welcome through this repository.

## Credits and inspiration

Deskspace brings together desktop icon management and several workspace ideas. Credit for the projects and people whose work helped make it possible:

- [Desktop Icons NG (DING)](https://gitlab.com/rastersoft/desktop-icons-ng) by **Sergio Costas**, building on earlier desktop-icons work by Carlos Soriano. Deskspace is a fork and retains the upstream history, copyrights, and attribution for its desktop icon and file-management foundation.
- [Maximize Window Into New Workspace](https://github.com/kyledross/gnome-shell-extension-maximize-to-empty-workspace) by **kyledross**, which inspired separating maximized or fullscreen applications into workspaces and regrouping restored windows. Deskspace adapts code from this extension with its original license notice preserved.
- [Overview on empty workspace](https://github.com/fthx/overview-on-empty-workspace) by **fthx**, which inspired opening Activities Overview when a workspace becomes empty.
- **Window Is Ready – Notification Remover** by **nunofarruca**, which inspired an option to use the system bell instead of interrupting your work with a window-attention banner.

You do not need to install these other extensions to use Deskspace. Their ideas and, where applicable, adapted code are included. See [feature origins and licensing](CONTRIBUTING.md#feature-origins-and-licensing) for more detail.

Deskspace is licensed under the GNU General Public License. See [COPYING](COPYING).
