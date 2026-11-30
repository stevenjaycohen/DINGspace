# Packaging and integration validation — 2026-11-29

## Runtime fixes and follow-up validation

The GTK4 rename popup now detaches and reparents with GTK4 widget APIs during an icon
redraw. It keeps the edit/cursor, does not treat that temporary detach as a user close,
and closes cleanly if the file disappears. Modern Nautilus operations now await platform
data, pass the actual dictionary, and release an exported Wayland parent handle after
the D-Bus reply, including error paths. The unused workspace-switch callback was removed.

Three fresh baseline sessions exposed the identity ordering bug: the first surfaces had
`window:1` while Shell's application cache still lacked the descriptor. Launch now waits
for `Shell.AppSystem` to recognize it, using `installed-changed`, enable-cycle cancellation,
and a ten-second timeout. Cancellation removes the temporary signal handlers and timer.

Final checks for these fixes:

- 109 JavaScript regression tests passed, including popup redraw/closure, all eight modern
  file-operation wrappers, failure cleanup, and application-cache ordering/cancellation.
- 14 Python packaging/installer tests passed against the rebuilt repository ZIP.
- 43 JavaScript and six Python files passed syntax checks; `git diff --check` passed.
- Both native GNOME Shell 51 configurations passed **36/36** assertions with two monitors:
  workspaces on the primary only, and workspaces on all monitors. New native checks cover
  the identity of the first surface, crash recovery, grid recreation without a process
  restart, the actual two-column GTK frame, popup reparenting, real Nautilus rename/copy,
  resolved parent-window metadata, and handle release. The GTK component helper runs only
  in the private test session and is excluded from the ZIP.

Reports and pre-fix snapshots are retained under `/tmp/deskspace-fixes-qs1y0feh/`.
The native sessions still log the previously observed missing optional services, bad-serial
window pings, and Shell teardown assertions. Their checks passed; normal login/logout,
physical input, hotplug, mixed scaling, and audible bell behavior remain manual checks.
The earlier trash inspection hit an environmental limit confirmed independently by Gio:
“Trashing on system internal mounts is not supported.” No filesystem/service change was
made to bypass it. The eight file-operation wrappers have automated argument/lifetime
coverage; native rename and copy ran on disposable files.


## Single-package transition

Deskspace now distributes `deskspace@stevenjaycohen.com.zip` with Shell modules and the
GTK4 application under `app/`. The old application release archive is removed. Source
installation stages the same unified layout. No installed standalone backend is searched,
changed, or removed. The application ID, UUID, schema ID/path, and interface version 2
are unchanged. Upstream DING attribution and feature acknowledgments remain intact.

The actual GTK4 DING `meson.build`, `scripts/export-zip.sh`, `dingManager.js`, `extension.js`,
`data/meson.build`, translation and schema builds were inspected. See
[the interface guide](../BACKEND_INTERFACE.md#upstream-packaging-reference) for links and
findings, including the distinction between source-install desktop registration and ZIP
payload assembly.

## Automated checks

Commands run for this transition:

```bash
./export-zip.sh --replace
node --experimental-vm-modules tests/workspaces.test.cjs
python3 -B -m unittest discover -s tests -p 'test_packaging.py'
python3 -B tests/run_gnome_integration.py --monitors 2 --report /tmp/deskspace-unified-native-primary.json
python3 -B tests/run_gnome_integration.py --monitors 2 --all-monitor-workspaces --report /tmp/deskspace-unified-native-all.json
```

- 101 JavaScript model tests passed. New coverage checks extension-local discovery,
  rejection of missing/malformed/incompatible/non-executable bundles, cancellation,
  ignoring obsolete XDG applications, registration failures, and cancellation during
  registration. Existing workspace, Files, dock, fade, lifecycle, and preference tests pass.
- 14 Python tests passed. They cover safe source installation, rollback, fingerprint
  checks, unchanged DING/settings data, customized descriptor preservation, retention of
  an obsolete standalone application, actual GJS/Gio exclusive registration/cancellation,
  and inspection of the finished upload ZIP (including relative ESM import closure,
  source equality, translations, resources, and executable modes).
- Syntax checks passed for 42 JavaScript files, six Python files, and three Bash wrappers;
  `git diff --check` passed. The actual `local_install.sh` source workflow also passed in
  a disposable prefix, with extension-local resources/cache and no external app install.
- Direct `gnome-extensions install` of the finished ZIP passed in a disposable XDG
  environment with no display/session bus. It compiled the extension-local schema and
  preserved the application executable permissions; stdout/stderr were empty.
- Meson staged build/export passed. It reported unavailable optional pkg-config/CMake
  discovery for gio-2.0; `glib-compile-schemas` was found and the native application ran.

## Native GNOME 51 coverage

The bounded runner extracts the actual release ZIP into an isolated XDG prefix and
compiles its schema as GNOME Extensions does. It provides no standalone backend or
preinstalled desktop descriptor. The extension registers its own application identity.
The runner uses private D-Bus, settings, runtime directories, Desktop files, and two virtual
monitors. It opens its own Files, test-application, and preferences windows and terminates
only its private session. It does not install into the user's live desktop.

The initial run passed all 24 existing assertions with primary-monitor-only workspaces.
Additional assertions check the registered application ID, completed fade, and absence of
a visible Deskspace dash item. Absence of a dash item is allowed: the first version of
this new assertion incorrectly required an item to exist, and was corrected. After correction, all 27 assertions passed in both configurations:

| Two-monitor configuration | Native assertions |
| --- | --- |
| Workspaces on primary monitor only | 27/27 passed |
| Workspaces on all monitors | 27/27 passed |

Coverage includes workspace 1, native Alt-Tab/application tracking, monitor surfaces,
Overview selection/dismissal/rapid navigation, first Files launch, Files maximization,
fullscreen/restore and manual movement, ordinary application separation, dynamic workspace
retention, disabling all desktop surfaces, preferences while disabled, and re-enabling
from another workspace. Native tests inspect window state, not physical keyboard input
or screenshots. Model tests separately exercise failure/restart safeguards.

Private-session logs include missing authentication/portal/PipeWire services, Mutter
bad-serial ping warnings while closing test windows, Adw introspection fallback warnings,
and Shell teardown assertions after session termination. They do not indicate an app
launch or preference import failure, but normal login/shutdown is not verified by this harness.

## Upload review

Checked the current [GNOME Extensions review guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html).
The ZIP keeps metadata at its root, includes the unchanged schema XML identity and
licensing/attribution, and excludes compiled GSettings caches, installers, build scripts,
Python, test probes, and developer dependencies. GTK imports remain in the separate app
and preferences process. Application scripts are readable GJS with module shebangs;
`app/deskspace.js` and `app/createThumbnail.js` retain mode 755. Metadata now declares the
existing clipboard file operations, as required by the review guidelines.

This is a packaging inspection, not approval by GNOME Extensions reviewers. No upload or
publication was performed. The existing GNOME 51 target is retained; acceptance of the
Shell version and the extension remains subject to the service's review at submission.

## Remaining manual checks

- Physical Alt-Tab, keyboard shortcuts, touchpad gestures, and interrupted transitions.
- Real monitor hotplug, mixed scaling/layouts, and fixed-workspace configurations.
- Drag-and-drop, context menus, Nautilus operations, archive support, thumbnails, and
  icon position persistence through a session restart with disposable files.
- Audible bell behavior and notification history in a normal session.
- Fresh normal login/logout, visual fade/Overview quality, and the two-column preferences
  layout at different display sizes. Native checks confirm preference opening; models
  confirm loading the shared frame without a desktop process, not every widget interaction.

No system runtime dependencies, plugins, services, or user-installed extensions were
upgraded or removed. Previously installed standalone payloads and custom descriptors
remain untouched by the new installer and bundled discovery.

Pre-change file snapshots are retained in `/tmp/deskspace-package-before-vjg0y8uw/`.
The two JSON native reports use the `/tmp/deskspace-unified-native-*.json` paths above.
Build, source-install, and unit-test temporary directories were removed by their harnesses.
