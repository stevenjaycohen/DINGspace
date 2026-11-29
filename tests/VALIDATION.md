# Packaging and integration validation — 2026-11-29

## Deskspace rename

The visible name and project identity now use **Deskspace**: extension UUID
`deskspace@stevenjaycohen.com`, application ID `com.stevenjaycohen.deskspace`, schema
`org.gnome.shell.extensions.deskspace`, and `/org/gnome/shell/extensions/deskspace/`.
The launcher, entry point, translation domain, private data directory, D-Bus paths,
repository URL, package names, and archives use `deskspace` as well. The actual Desktop
folder is unchanged. Backend interface 2 rejects mismatched components. Upstream DING
and feature credits remain intact. There is no migration or recognition of old installs.

Rename verification passed:

- 98 JavaScript model tests and 11 installer tests.
- 24 native assertions with two virtual monitors and workspaces on all monitors.
- 24 native assertions with two virtual monitors and workspaces on the primary only.
- Syntax checks for all 40 JavaScript runtime/probe files, Python syntax checks, and
  targeted undefined-name linting.
- Frontend ZIP inspection: 18 entries, matching current source, with the new identity
  and no old-name references, application payload, or compiled schema cache.
- Application archive: 70 payload fingerprints verified; its installer completed a
  clean installation in a disposable prefix with the new launcher, entry point,
  manifest, schemas, and `deskspace.mo` translations.

Items 1–18 are implemented. Item 19 has automated native coverage and still requires
the manual checks below. Item 20's installation documentation and review notes are updated.

## Passed

- 98 JavaScript regression tests and 11 Python installer tests.
- Staged component builds and installation from both release artifacts.
- Clean installation into an isolated prefix, preservation of the original DING
  sentinel, and removal of obsolete files owned by Deskspace's installation manifest.
- Customized descriptor preservation, modified-file refusal, payload integrity,
  app-only upgrades, and rollback after schema compilation failure.
- Preferences model checks without a running backend, including dependency errors
  and cancellation when the preferences window is destroyed.
- In an isolated headless GNOME Shell/Mutter 51.0 session with two virtual monitors:
  initial Desktop workspace, primary NORMAL/non-sticky classification, completed
  fade, monitor detection, native Alt-Tab inclusion, and registered app identity.

## Native integration runner

`tests/run_gnome_integration.py` stages both components and starts a bounded headless
GNOME Shell/Mutter 51.0 session. It uses private settings, D-Bus, runtime files, and a
project-local test Desktop. It opens only its own Files, test-app, and preferences
windows. It does not migrate or change the user's installed extension or normal Desktop.
The script is executable (mode 755). Example commands:

```bash
python3 -B tests/run_gnome_integration.py --monitors 1
python3 -B tests/run_gnome_integration.py --monitors 2
python3 -B tests/run_gnome_integration.py --monitors 2 --all-monitor-workspaces
```

The runner checks initial workspace membership, monitor surface count, absence of desktop
surfaces on an empty workspace, Overview's selected workspace, dismissal, rapid navigation,
the preference switch, native Desktop activation and Alt-Tab inclusion, first Files launch,
Files maximization/fullscreen/restore, manually moved Files, ordinary app separation,
dynamic workspace retention, disable/re-enable, and preferences with the extension disabled.
It observes window state; it does not compare screenshots or simulate physical input.

Workspace integration coverage:

| Configuration | Native assertions |
| --- | --- |
| One virtual monitor (before the full identity rename) | 24/24 passed |
| Two virtual monitors, workspaces on primary only | 24/24 passed |
| Two virtual monitors, workspaces on all monitors | 24/24 passed |

All 40 frontend/backend/probe JavaScript files passed Node syntax checks. Targeted
undefined-name linting passed for the changed runtime modules and native probe. Both
release archives were rebuilt. Meson reported missing optional pkg-config/CMake discovery
for gio-2.0; it found `glib-compile-schemas`, completed the build, and the resulting app ran
in the native sessions. This was not a runtime GI failure.

The old assertion that every secondary surface must be non-sticky was incorrect.
GNOME's primary-monitor-only workspace mode can make secondary windows implicitly sticky.
The refined test verifies that the entire surface is absent off Desktop, rather than
requiring a particular sticky property. Another assertion now compares current window
membership after workspace reordering instead of retaining an obsolete workspace object.

## Verified fixes during item 19

**Overview selecting the previous workspace:** reproduced before the change. Native events
showed active workspace index 1, then Overview opening during the workspace animation,
then active workspace and Overview's adjustment returning to index 0. The corrected
`EmptyWorkspaceOverviewBehavior` waits for `Clutter.Stage.is_grabbed` to become false and
rechecks the current workspace in an idle callback. It disconnects its temporary listener
on replacement or disable. Opening Overview, dismissing it, rapid navigation, and turning
the option off passed native checks. Production code uses no private Overview adjustment,
fixed delay, or polling. The test reads the private adjustment only to observe selection.

**Startup from another workspace:** enabling from Overview could leave the primary Desktop
on workspace 1 without delivering a map event, so the startup view never completed. A
successful initial launch now selects workspace 1 when Start on Desktop is enabled, allowing
the normal map handler to finish. Missing dependencies, failed spawns, Overview startup
mode, and ordinary post-startup restarts do not get this new workspace selection.

**GNOME 51 API warning:** `Meta.Window.unmaximize()` now receives zero arguments. The
previous call produced a native warning saying it expected zero and received one. Model
tests enforce the current signature; subsequent native logs no longer showed that warning.

Private nested sessions report missing portal/authentication services, occasional Mutter
bad-serial ping warnings during automated window closure, and sometimes Shell teardown
assertions after termination. These are recorded as harness/environment limitations,
not evidence that a normal login/shutdown is validated.

## Remaining manual checks for item 19

These are required before calling the complete integration matrix verified:

1. Physical keyboard shortcuts and touchpad gestures, including interrupted gestures.
   The automated runner invokes Shell's workspace action, not physical input events.
2. Real monitor hotplug, scaling, and mixed display arrangements; fixed-workspace mode.
3. Drag-and-drop, context menus, Nautilus file operations, archives, thumbnails, and
   spatial position persistence through a process/session restart using disposable files.
4. Audible system-bell behavior, muted-sound fallback, and notification history in a
   normal desktop session. The model tests cover notification handling.
5. A fresh login/logout and subjective fade/Overview rendering; manual settings layout
   inspection at different display sizes. The headless preferences check verifies opening,
   not visual layout or every widget interaction.

## Item 20: documentation and review preparation

The README explains the two-part installation, shared icon-position metadata,
Desktop Settings, and the workspace features in user-facing language. CONTRIBUTING describes
component builds, tests, artifacts, identity ownership, and the review-facing architecture.
`BACKEND_INTERFACE.md` records the compatibility and launch contract. Upstream and feature
credits remain intact. No review comment or release has been posted automatically.
