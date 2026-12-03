# Flowspace

**small changes||smoother workflows**

Make room for the window you're working in. Choose your next task when a workspace is empty. Hear when another window needs attention.

Flowspace brings these three small changes to GNOME, with a switch for each so you can use the ones that suit you.

## Give your windows room

Maximize a window or make it fullscreen, and Flowspace can separate it from other windows into a workspace of its own. Restore it to bring it back together with your other work.

Files follows the same rules as your other applications. Placement respects GNOME's setting for workspaces on the primary monitor or across all monitors.

## Choose what comes next

When you switch to an empty workspace, or its last window leaves, Flowspace opens Activities Overview. Pick another open application or start something new—the choice is yours.

## Hear when a window is ready

Flowspace can play the system bell instead of showing a “Window is ready” banner. The notification stays in GNOME's notification list, ready for you to select when you want to return to that window.

If the system bell or the application's notification sounds are disabled, the normal banner is used instead.

## Install

Flowspace is for **GNOME Shell 51**. It isn't listed on GNOME Extensions yet; install it using the ZIP below.

1. **[Download Flowspace](https://github.com/stevenjaycohen/flowspace/raw/refs/heads/master/flowspace%40stevenjaycohen.com.zip)** and save it to your **Downloads** folder.
2. Open a terminal and run:

   ```bash
   gnome-extensions install --force "$HOME/Downloads/flowspace@stevenjaycohen.com.zip"
   ```

3. Log out and back in, then open the **Extensions** app and enable **Flowspace**.

The ZIP is ready to install. You don't need to build it or install the extensions credited below.

To update, download the latest ZIP and run the same command, then log out and back in. You can leave Flowspace enabled while installing an update.

## Make it yours

![Flowspace preferences showing the three independent workflow switches](docs/preferences.png)

Open **Flowspace's preferences** in the Extensions app. All three options start enabled, and you can turn each one off independently:

| Setting | What it changes |
| --- | --- |
| Move maximized and fullscreen windows to workspaces | Give windows room when maximized, then regroup them when restored. |
| Show Overview on empty workspaces | Let you choose your next task when a workspace is empty. |
| Use system bell for “Window is ready” alerts | Sound the bell while keeping the notification available. |

If one of the corresponding standalone extensions below is enabled, Flowspace lets it handle that behavior.

**Coming from Deskspace?** Turn Deskspace off before enabling Flowspace, since their workspace behaviors overlap. Flowspace uses its own preferences and leaves your Desktop files and saved Deskspace settings alone.

## Credits

Flowspace brings together ideas from three GNOME extensions:

- **[Maximize Window Into New Workspace](https://github.com/kyledross/gnome-shell-extension-maximize-to-empty-workspace)** by **Kyle Ross (kyledross)**. Its window-placement code is adapted here with the original GPL-2.0-or-later notice preserved.
- **[Overview on empty workspace](https://github.com/fthx/overview-on-empty-workspace)** by **fthx**. Flowspace independently implements its empty-workspace workflow.
- **Window Is Ready – Notification Remover** by **nunofarruca**. Flowspace independently implements the attention-alert workflow, keeping GNOME's notification available.

The project began as Deskspace, whose desktop foundation came from **Desktop Icons NG (DING)** by **Sergio Costas**, building on earlier work by **Carlos Soriano**. That history is preserved in Git.

## Contributing and license

For source builds, testing, and development, see [CONTRIBUTING.md](CONTRIBUTING.md). Recorded checks and remaining manual tests are in [tests/VALIDATION.md](tests/VALIDATION.md).

Flowspace is distributed under **GPL-3.0-only**. The adapted maximize module retains its **GPL-2.0-or-later** notice. See [COPYING](COPYING) and the source notices.
