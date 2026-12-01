# Deskspace

**The workspace for your Desktop.**

Your desktop is a place to work, not just a background behind your windows. Deskspace gives it **workspace 1**, with your files, folders, and icons arranged where you want them. Switch to other workspaces for your applications, then return to your desktop whenever you like.

Deskspace takes a cue from the Workspace Manager in NeXTSTEP and OPENSTEP: the desktop and file browser should feel like parts of the same place to work. In GNOME, Deskspace brings Desktop and Files together while keeping the workspace navigation you already know.

## What Deskspace does

- **Gives your desktop its own workspace.** Your icons stay on workspace 1 instead of appearing behind every workspace.
- **Makes the desktop easy to return to.** Find **Deskspace** under **Files** in Alt-Tab, select its preview in Activities Overview, or use your normal workspace shortcuts.
- **Keeps Files close by.** Your first GNOME Files window opens on the desktop workspace. You can maximize it without being moved away.
- **Makes room for other applications.** When you maximize or fullscreen an app, Deskspace can give it a workspace of its own. Restoring the window brings it back together with your other work.
- **Keeps familiar desktop features.** Arrange icons, drag and drop files, use context menus and thumbnails, and select multiple files. You can show Home, Trash, external drives, and network locations.
- **Works with multiple monitors.** Desktop icons stay associated with your desktop workspace across your displays.

You can also open ordinary application windows on workspace 1. They appear in front of your desktop icons, just as you would expect.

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

Deskspace appears in Activities Overview like a normal window, showing your desktop and icons together. In Alt-Tab, it shares the **Files** application group with Nautilus browser windows. GNOME's **current workspace only** Alt-Tab setting can hide windows on other workspaces. Your workspace shortcuts and Overview will still work.

Files stays in the dock even when Desktop is its only window. Selecting Files then returns you to Desktop; use Files' **New Window** action to open a browser. Closing the last browser leaves Desktop available under Files.

### Keep Files on your desktop workspace

When no Files windows are open, opening **Files** places its first window on workspace 1. Deskspace doesn't open Files automatically at login.

Maximize Files, make it fullscreen, or restore its window: it stays on its current workspace. You can move a Files window elsewhere if you want, and any Files windows you already had open stay where you put them.

Once you've closed every Files window, the next one you open starts on Deskspace again. Both behaviors are optional.

### Give applications room to work

With the workspace option enabled, maximizing or fullscreening an application can place it on a separate workspace. Restore its window to bring it back alongside your other work.

When you close an application, Deskspace prefers another open application on an occupied workspace rather than taking you to an empty desktop. Closing the final application returns you to Deskspace automatically.

## The NeXTSTEP and OPENSTEP idea

In NeXTSTEP and OPENSTEP, the **Workspace Manager** brought together the desktop, file management, and application navigation. Its **File Viewer** let you browse folders and open documents, while the **Dock** kept Workspace Manager within easy reach. You didn't have to think of your desktop and file browser as unrelated applications; they belonged to the same working environment.

Deskspace draws on that idea without trying to reproduce NeXT's appearance or replace GNOME. Your desktop is a real, accessible GNOME workspace. Its window joins Nautilus browser windows under **Files** in Alt-Tab, and the Files icon remains in the dock even when you've closed the last browser window. Choose Files to return to the desktop; use **New Window** when you want to browse folders. Open Files when no browser is running, and its first window starts on your desktop workspace (unless you've turned that option off).

GNOME still controls workspaces and Activities Overview, and Nautilus remains your file browser. Deskspace simply makes the desktop feel like somewhere you can leave, return to, and work from—not a backdrop you have to uncover.

For a look at the original interface, see the [NeXTSTEP Quick Start guide (1994)](https://bitsavers.trailing-edge.com/pdf/next/NeXTSTEP_Quick_Start_1994.pdf).

## Make Deskspace your own

Right-click an empty area of your desktop and choose **Deskspace Settings**, or open Deskspace's preferences in GNOME Extensions.

The left column controls workspace behavior; the right column contains desktop icon and Files preferences.

| Workspace setting | What it changes |
| --- | --- |
| **Start on Deskspace** | Begin on workspace 1, or start in Activities Overview instead. |
| **Open Files on Deskspace** | Put your first Files window on workspace 1 when none are already open. |
| **Deskspace fade (seconds)** | Set the desktop's appearance effect from 0 (off) to 5 seconds. The default is 2.5. |
| **Keep Files on its current workspace** | Keep Files in place when you maximize, fullscreen, or restore its windows. |
| **Show Overview on empty workspaces** | Open Activities Overview when you arrive at an empty workspace or its last window leaves. |
| **Move maximized and fullscreen windows to workspaces** | Separate maximized applications into workspaces and regroup them when restored. |
| **Use system bell for “Window is ready” alerts** | Sound the system bell instead of showing an attention popup. |

All six switches are on by default; the fade begins at 2.5 seconds. You can turn each one off independently.

In the **desktop icons and Files** column, you can change icon size and arrangement, choose whether to show Home, Trash, and drives, and adjust options such as single- or double-click and hidden files. Some Files options are shared with GNOME Files.

Most settings apply right away. **Start on Deskspace** applies at your next login or extension enable. Files options affect new window behavior rather than relocating windows you already have open. The fade follows GNOME's animation settings.

If sounds are disabled, the normal “Window is ready” popup is used instead. Otherwise, its notification remains in GNOME's notification list so you can return to it later.

## Requirements

Deskspace is designed for **GNOME Shell 51 on Wayland** and has been tested on **Debian Testing**.

You will need GNOME Files (Nautilus), GJS, GTK 4, libadwaita, and the required GObject introspection libraries. Archive actions use File Roller or GNOME AutoAr. You also need a **Desktop** folder in your home directory.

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

**What if Alt-Tab doesn't show Deskspace?**

Look under the Files application group. Also check whether GNOME is set to show windows only from the current workspace. Use Activities Overview or your workspace shortcuts to return to workspace 1.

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
