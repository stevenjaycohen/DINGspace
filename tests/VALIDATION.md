# Packaging and integration validation — 2026-12-01

## Keyboard focus after login — 2026-12-03

Starting on Deskspace now activates the Desktop window as well as selecting
workspace 1. Selecting the workspace alone could leave another startup app
holding keyboard focus, so Ctrl+N never reached Desktop. This happens once;
later application focus choices and the start-in-Overview preference are unchanged.

Verified:

- The controlled native `startup-focus` case reproduced the missing focus and
  missed Ctrl+N before the fix, then passed 11/11 checks after it. Reports:
  `/tmp/deskspace-login-focus-baseline.json` and
  `/tmp/deskspace-login-focus-fixed.json`. It gives a test autostart window focus
  before the startup view is selected and sends Ctrl+N without first activating
  Desktop. The virtual keyboard is created before Desktop maps.
- Ordinary headless startup already passed 10/10 checks before the fix with that
  keyboard setup; it did not reproduce the user's physical login conditions.
  An earlier failure with a late-created virtual keyboard was not treated as
  evidence of an application defect.
- Native `startup-overview` passed 8/8 checks after the fix:
  `/tmp/deskspace-login-overview-fixed.json`.
- 159/159 JavaScript model tests and 17/17 Python packaging tests passed.
  Syntax checks passed for 45 JavaScript and 6 Python files; `git diff --check`
  passed. The unified ZIP was rebuilt and used by the native tests.

These were private GNOME 51 sessions, not a live login test. Still check Ctrl+N
immediately after a normal logout/login, before opening another application.
The runner preserved mounted test runtime `.dsr-wcemuct2/`; it was not removed
or unmounted. The existing `.dsr-b6gx4ow2/` was left untouched.

## New Window Here — 2026-12-02

The Files dock menu now says **New Window Here**. It opens a normal Home browser,
unmaximized, on the workspace selected when the menu action was activated. It
bypasses the optional first-browser-on-Desktop rule only for that identified
window. Existing windows retain their state, and ordinary launches retain their
workspace preferences. The normal Files dock click continues to focus Desktop.

Verified:

- 158/158 JavaScript model tests passed. Added cases cover menu restoration,
  generic/action-backed menu entries, captured workspaces, repeated requests,
  unmaximization, failed launches, cancellation, map timeouts and deferred policy
  callbacks after disable.
- The native `files-new-window-here` case passed 17/17 checks in
  `/tmp/deskspace-new-window-here-navigation.json`. It checks the actual menu
  label/action, current-workspace focus, remembered maximization, both values of
  keep-files-on-workspace, preservation of the first-browser preference, an
  existing maximized browser, cancellation and restoration on disable. Workspace
  change tracing confirms there is no intermediate visit to workspace 1.
- The same native scenario passed 15/15 checks with two monitors and workspaces
  on every monitor in `/tmp/deskspace-new-window-here-final.json`, before the two
  navigation-trace assertions were added.
- The existing Files identity/dock scenario passed 23/23 checks in
  `/tmp/deskspace-new-window-here-regression.json`, including other-app activation,
  middle-click New Window, ordinary Quit/reopen and authenticated Desktop identity.

Native commands used:

```bash
python3 -B tests/run_gnome_integration.py --case files-new-window-here --report /tmp/deskspace-new-window-here-navigation.json
python3 -B tests/run_gnome_integration.py --case files-new-window-here --monitors 2 --all-monitor-workspaces --report /tmp/deskspace-new-window-here-final.json
python3 -B tests/run_gnome_integration.py --case files-identity --report /tmp/deskspace-new-window-here-regression.json
```

These are private headless sessions. Physical menu/keyboard activation, real
mixed-scale monitors and simultaneous unrelated Home-window launches remain
manual checks. Ambiguous new-window identities fail with a diagnostic instead
of moving an arbitrary browser. The tests did not change live settings.
After validation, the unified package was installed locally without disabling
Deskspace. Installed files matched the checkout and Enabled: Yes / State: ACTIVE
was confirmed. The next Shell session loads the updated modules.

## Files dock focuses Desktop — 2026-12-02

Reproduced the reported Overview click failure from another occupied workspace:
Shell's Files window list put the hidden sticky metadata helper ahead of Desktop,
so a normal app activation left the current app focused. Selecting Deskspace from
the window menu already used direct window activation and worked.

Normal Files dash clicks now directly focus the authenticated primary Desktop on
workspace 1, even with browser windows open. The hook is specific to Files; other
apps, modified clicks and New Window retain native behavior. Signal hooks are
removed on icon replacement, destruction and extension disable. README describes
the user-facing click behavior; implementation details are in BACKEND_INTERFACE.md.

Verification:

- 150/150 JavaScript model tests passed, including open browsers, Ctrl/middle-click
  pass-through, other apps, absent Desktop, icon replacement and cleanup.
- 17/17 Python packaging tests, syntax checks for 45 JavaScript and six Python
  files, the rebuilt ZIP's runtime-source checks, and `git diff --check` passed.
- The native `files-identity` probe passed 23/23 assertions in
  `/tmp/deskspace-files-dock-verified.json`. It checks Files dock clicks from another
  occupied workspace with and without browsers, another app's dock activation,
  middle-click New Window, Files grouping, ordinary Quit/reopen and disable.
- The original native reproduction failed its new dock-focus assertion in
  `/tmp/deskspace-files-dock-baseline.json`; it passed after the fix.
- The additional pointer-driven other-app check initially sent no click to the
  icon. The harness now primes the virtual pointer and retries only if its first
  press emitted no click. The focus assertion was retained. The disposable test
  app also has its own descriptor in the private XDG applications directory.
- One preliminary run preserved `.dsr-b6gx4ow2/` because a document-portal mount
  remained. It was not traversed or manually unmounted. The final native run
  exited successfully. This is headless input simulation, not a physical-mouse
  or live-session check.

After validation, `./local_install.sh` installed the dock fix locally without
disabling Deskspace. Installed code and bundled documentation matched the checkout;
Enabled: Yes / State: ACTIVE was preserved. The next Shell session loads the
updated JavaScript; no live reload was forced.

## Folder-like dragging and the Files metadata helper

Deskspace now opens a hidden Nautilus window on Desktop before starting its GTK
desktop process. This keeps Nautilus's directory metadata loaded for outgoing drag
decisions. The workaround, public calls used, ownership checks, cancellation, and
compatibility risks are documented in `BACKEND_INTERFACE.md`. README is unchanged.

Drops onto Desktop and its folder icons now prefer Move when the first source is
deletable and shares the destination filesystem, and Copy otherwise. GTK/Wayland
still negotiate Ctrl-copy and Shift-move; the background no longer overrides an
explicit Copy. File transfers remain Nautilus operations. No application data,
settings identity, separate-process window authentication, or installation layout
was changed.

Results actually obtained on GNOME Shell/Mutter 51.0, Nautilus 51.0.1 and GTK 4.24.1:

| Check | Result |
| --- | --- |
| JavaScript model regressions | 147/147 passed |
| Python packaging tests | 17/17 passed |
| JavaScript / Python syntax | 45 / 6 files passed |
| Native same-filesystem drags and helper lifecycle | 17/17 passed |
| Native Files/Desktop identity, ordinary Quit/reopen | 19/19 passed |
| Native two-monitor regression, primary-only workspaces | 53/53 passed |
| Native two-monitor regression, workspaces on every monitor | 53/53 passed |
| Native cold Shell startup and fade | 8/8 passed |
| ZIP build, runtime source comparison, permissions and exclusions | passed |
| `git diff --check` | passed |

Commands used for the final checks and named native probes:

```bash
node --experimental-vm-modules tests/workspaces.test.cjs
python3 -B -m unittest discover -s tests -p test_packaging.py
python3 -B tests/run_gnome_integration.py --case file-drag --report /tmp/deskspace-drop-complete.json
python3 -B tests/run_gnome_integration.py --case files-identity --report /tmp/deskspace-files-helper-recovery-final.json
python3 -B tests/run_gnome_integration.py --monitors 2 --report /tmp/deskspace-helper-regression-primary-fixed.json
python3 -B tests/run_gnome_integration.py --monitors 2 --all-monitor-workspaces --report /tmp/deskspace-helper-regression-all.json
python3 -B tests/run_gnome_integration.py --case startup --report /tmp/deskspace-helper-cold-start.json
```

The drag probe sends virtual pointer/keyboard events between real GTK windows and
checks destination contents and whether the source remains. It verifies default
Move, Ctrl-copy and Shift-move in both directions between private Desktop and
Documents directories on the same filesystem. It also checks a hidden helper,
disable while Files Open is pending, preservation of an existing browser,
disable/re-enable, SIGKILL of the isolated Nautilus process, survival of Deskspace's
GTK process, and helper recreation under Nautilus's new unique bus owner.

The full native suites cover workspace 1, Alt-Tab identity, dock visibility,
Overview navigation, Files placement/maximize/fullscreen/restore, ordinary-app
separation, fade completion, monitor surfaces, disabled preferences, GTK settings
widgets, real Nautilus rename/copy, client restart, rapid enable cycles, and failed
startup recovery. The cold-start probe confirms GTK still launches during Shell
startup, with the fade deferred until startup completes.

The first full native run passed 51/53 checks: making the helper sticky alone did
not exclude it from Deskspace's workspace counts. Explicit helper exclusion fixed
empty-workspace Overview and maximized-app separation; both configurations then
passed 53/53. Force-quit testing also found simultaneous browser/helper creation,
now resolved using Nautilus's exported window-to-folder mapping. Ordinary Quit can
leave the service alive, so browser mapping also restores a closed helper.

The metadata-only experiment returned two successful SearchProvider2 replies but
the subsequent real outgoing drag still copied. A disposable URI-only provider
matching GTK4 DING also reproduced the copy. Early drag probes that failed to
reach GTK, and a force-quit probe that waited for Nautilus's long-lived primary
process to exit, were corrected; those preliminary failures aren't counted as
successful product checks. Experimental provider changes were removed.

One earlier integrated run saved 11 passing checks, then failed in Python runtime
cleanup on a document-portal mount. Its runtime `.dsr-ni_vmqja/` remains; it was not
manually traversed or unmounted. The runner now checks mount metadata and preserves
mounted runtimes with an explicit warning rather than recursively cleaning them.
The pre-existing `.dsr-z7zfhubi/` from the fade work is also untouched. Later final
native runs exited successfully. Private-session portal/selection warnings and
Shell teardown assertions remain in the reports; no live-session validation is
implied. Meson reported unavailable pkg-config/CMake during optional GIO discovery;
the ZIP build completed and its real GTK application ran in the native tests.

Reports are under `/tmp/`: `deskspace-drop-complete.json`,
`deskspace-files-helper-recovery-final.json`,
`deskspace-helper-regression-primary-fixed.json`,
`deskspace-helper-regression-all.json`, and `deskspace-helper-cold-start.json`.
The final two-monitor suites include the workspace-occupancy fix. Validation used
private installations and did not change the user's live settings or submit an
external bug report. After validation, `./local_install.sh` installed the unified
package locally without disabling Deskspace. Installed runtime files matched the
checkout, the GTK entry point remained executable, and Deskspace reported Enabled:
Yes / State: ACTIVE before and after installation. This verifies installation on
disk; the next Shell session loads the new JavaScript modules.

Remaining manual checks:

- Physical mouse/touchpad drags, including modifier changes during a drag.
- Transfers to another physical filesystem, removable disks and network folders;
  cross-filesystem defaults are model-tested, not exercised with a real second disk.
- Normal login/logout, visual startup smoothness and any helper-window flash.
- Real monitor hotplug and mixed scaling.
- Opening another Desktop-folder browser at exactly the same time as the helper.
  If both new windows show Desktop, the safe result is a warning with both left
  untouched; do not hide or close a user window based on its title.

## Deskspace Fade In toggle

The duration slider is replaced by the boolean `desktop-fade-in` switch, labeled
Deskspace Fade In. Enabled fades always use 500 ms and respect system animations.
The old numeric key is retained only for one-time preference migration: zero maps
to off, positive values map to on, and an explicit new toggle value takes priority.
Both Shell startup and standalone preferences perform this migration.

135 JavaScript tests and 17 Python packaging tests passed, along with JavaScript
and Python syntax checks and `git diff --check`. The ZIP and README were updated.
The native migration probe passed 8/8 checks, including preferences with Desktop
disabled. Both cold-start view probes passed 8/8 assertions with the fixed fade.
The Overview probe's runner then failed during temporary-runtime cleanup because
its document-portal mount was disconnected (`.dsr-z7zfhubi/doc`). That runtime
directory remains; its mounted path was not traversed or removed manually.
The subsequent full regression/UI-component runs were not started. The added
GTK switch/binding assertions therefore remain unexecuted in this pass.

Reports: `/tmp/deskspace-fade-toggle-migration.json`,
`/tmp/deskspace-fade-in-startup-desktop.json`, and
`/tmp/deskspace-fade-in-startup-overview.json`. The tested version was subsequently
installed locally on 2026-12-01 without disabling Deskspace. Enabled/ACTIVE state
was verified before and after, and installed modules/schema match the source.
Logout/login loads the new toggle and preference migration.

## Nautilus shortcuts on Desktop

Desktop now accepts Ctrl+N for a real Nautilus New Window action, Ctrl+O for the
existing selected-item Open action, Ctrl+I for selected-item properties, and Ctrl+R
for the existing F5 refresh operation. Unhandled Ctrl/Alt combinations pass through
instead of becoming filename-search text, preserving GTK application accelerators
such as Ctrl+Shift+N for New Folder. Plain typing still searches desktop items.
Missing Files descriptors and synchronous New Window launch errors produce a
component-specific diagnostic and notification.

The direct keyboard undo/redo branches also referenced nonexistent `doUndo()` and
`_doRedo()` methods. A regression reproduced the TypeError; those branches now
activate the existing registered undo/redo file-operation actions.

Results: 135/135 JavaScript tests, 17/17 Python packaging tests, syntax for 44
JavaScript and six Python files, and `git diff --check` passed. The ZIP was rebuilt
with the shortcut implementation and the README shortcut table.

The new `--case desktop-shortcuts` probe sends virtual keyboard events inside the
private GNOME 51 compositor. Both two-monitor configurations passed 7/7 checks,
covering real Ctrl+N browser creation, another Ctrl+N creating a distinct window,
Ctrl+Shift+N creating a folder, and Ctrl+R leaving the desktop operational. The
existing primary-monitor workspace regression run passed 50/50 assertions,
including rename/copy operations and lifecycle transitions. These three Shell
logs contained no JavaScript errors. Reports:
`/tmp/deskspace-desktop-shortcuts.json`,
`/tmp/deskspace-desktop-shortcuts-all.json`, and
`/tmp/deskspace-shortcuts-regression-primary.json`.

Ctrl+O/Ctrl+I dispatch, modified-key pass-through, New Window registration and
launch errors, and undo/redo dispatch have focused model coverage. Normal-session
selection/focus behavior, physical shortcut input, and the selected-item Open and
Properties dialogs still need interactive validation. The tested version and new
README were installed locally on 2026-12-01 without disabling Deskspace. Its
enabled/ACTIVE state was verified before and after, and the installed shortcut
modules and README match the source. Logout/login loads the updated code.

## Files close-navigation exception

Files/Nautilus windows are now excluded from the automatic close-navigation rule,
using the existing GTK application ID/WM-class identifiers. This applies on every
workspace; other applications retain their existing behavior. Closing Files on
workspace 1 therefore leaves the desktop selected even when another app is open
elsewhere. Elsewhere, GNOME's normal empty-workspace behavior still applies.

The new regression failed before the exclusion. Final checks passed: 131/131
JavaScript tests, 17/17 Python packaging tests, syntax for 44 JavaScript and six
Python files, and 50/50 native GNOME assertions with two monitors and workspaces on
the primary monitor. The native test closes a real Files window on Desktop with
another app open, then verifies ordinary-app close navigation still works. No
JavaScript errors appeared in its Shell log. Report:
`/tmp/deskspace-files-close-exception-primary.json`. The all-monitor workspace mode
was not rerun for this change. ZIP rebuilt; `git diff --check` passed. No live
installation or commit was performed.

## GTK startup overlap experiment

GTK discovery, registration, and launch now begin during Shell startup. Workspace
policies retain their previous startup-complete boundary. A desktop that maps early
stays transparent until Shell is ready, then fades in after Overview hides when
Start on Deskspace is enabled. Starting in Overview still fades the desktop there.
Startup completion refreshes monitor geometry and applies the requested view even
if Desktop already mapped. Disable removes the completion listeners and pending fades.

The new cold-start probe instruments only the disposable extension copy, recording
GTK launch, Shell startup completion, and actual fade calls. The original ZIP failed
the launch-overlap assertion while passing the existing fade/view checks. Normal-login
probes preload the descriptor, matching an installation that has already registered
Deskspace. A fresh installation can still wait for Shell's application cache; that
registration safeguard is unchanged and remains covered by the full regression case.

Final results:

- 130/130 JavaScript regressions and 17/17 Python packaging tests passed.
- Syntax checks passed for 44 tracked JavaScript and six Python files.
- Both two-monitor cold-start probes passed 8/8 assertions: Start on Deskspace,
  and Start in Overview. GTK launched approximately 943 ms and 940 ms before Shell
  startup completion, respectively. Fades began after completion in the requested
  view, and every monitor surface reached full opacity on workspace 1.
- Both existing two-monitor GNOME 51 configurations passed 49/49 assertions,
  including fresh registration, cancellation, rapid cycles, restart, Files grouping,
  workspace navigation, fade, monitor geometry, and preferences. All four final
  Shell logs had no JavaScript errors.
- The ZIP was rebuilt; archive/source parity and `git diff --check` passed.

Reports are `/tmp/deskspace-early-start-final-desktop.json`,
`/tmp/deskspace-early-start-final-overview.json`,
`/tmp/deskspace-early-start-final-primary.json`, and
`/tmp/deskspace-early-start-final-all.json`.
These are isolated-session timings, not measurements of an interactive login on the
user's desktop. The tested version was installed locally on 2026-12-01 without
disabling Deskspace. Enabled/ACTIVE state was verified before and after, and the
installed startup modules match the tested source. A logout/login is needed to
load the updated Shell code and visually check startup smoothness and fade timing.

## Files/Desktop grouping prototype

Desktop surfaces now set their Wayland application ID to `org.gnome.Nautilus`
after GTK maps them. Setting it at realize time did not work: GTK subsequently
restored Deskspace's ID. The mapping-time setter groups Desktop and real Nautilus
windows in the same native Shell application without changing Deskspace's
GApplication/D-Bus ID, extension UUID, schema, or authenticated Wayland ownership.

Files stays visible in the dock, including when only Desktop is open. The separate
desktop-dock controller is no longer enabled and its switch is removed from the
settings UI. Native Files activation selects Desktop when no browser is open;
New Window launches Nautilus. This is the chosen behavior for the prototype.
Desktop surfaces are excluded from browser-placement and Files-restore logic even
though their Wayland application ID matches Files.

Verification:

- 125/125 JavaScript regressions passed, including a Files-grouped desktop that
  must not prevent the first real browser from opening on workspace 1.
- 17/17 Python packaging tests passed; the ZIP was rebuilt with the updated
  application, preferences, and documentation.
- 44 tracked JavaScript and six Python files passed syntax checks.
- The dedicated `--case files-identity --monitors 2` native probe passed 18/18
  checks. It exercises shared Shell application identity, separate GTK IDs and
  processes, authenticated ownership, real New Window launches, browser placement,
  maximize, dock visibility, final-browser closure, native activation, Files Quit,
  and disabling Desktop while leaving a Nautilus browser running.
- Existing two-monitor GNOME 51 regression runs passed 49/49 checks each, both
  primary-only and all-monitor workspaces. Both Shell logs had no JavaScript errors.

Reports: `/tmp/deskspace-files-identity-final.json`,
`/tmp/deskspace-files-regression-primary.json`, and
`/tmp/deskspace-files-regression-all.json`. Automated tests ran in private sessions.
The prototype was subsequently installed locally for daily use on 2026-12-01,
without disabling Deskspace. Enabled/ACTIVE state was verified before and after;
the installed modules match the tested source and local diagnostic logging remains
enabled. Logout/login is needed to load the updated Shell code.
A normal-session trial still needs
physical Alt-Tab/window selection, dock clicks and New Window, browser Quit, and
real monitor changes. The parent manual checklist below also applies.

## Installation without changing extension state

Removed the installer's enabled-extension gate and the disable-first instructions.
The installer does not query or change Shell's enabled-extension state. Its existing
file fingerprints, modified-file checks, and rollback behavior are retained.
The updated regression installs and updates in a private XDG layout while rejecting
any attempted `gnome-extensions` invocation. All 17 Python packaging tests passed;
124 JavaScript tests, syntax checks, the ZIP rebuild, and `git diff --check` passed.

The source installer then updated the user's installation while Deskspace remained
enabled and ACTIVE before and after. The installed navigation modules match the
tested source, and the existing local `debug-logging=true` preference is unchanged.
No disable or enable command was used. Logout/login loads the updated Shell code;
native results below come from private sessions, not the still-running old session.

## Closing applications across workspaces

The close path now prefers a surviving application on another occupied workspace
before falling back to Deskspace. It leaves a normally focused application alone;
background closes do not switch workspaces. Minimized applications still count as
open. Explicit Alt-Tab/Overview activation of Deskspace is unchanged.

The maximize handler no longer treats destruction as restoration: it clears its
tracking without reordering workspaces or moving surviving windows. The desktop
controller makes the focus choice in a single idle callback after Mutter removes
the closing window; disable cancels that callback and disconnects its signal.

Native verification also exposed a positioning timer race: `move_frame()` can emit
`position-changed` and schedule a new source before the old callback returns.
Clearing the old source ID before moving retains ownership of the new source, so
disable can cancel it. A focused regression exercises this reentrant sequence.

The original ZIP failed both new native close-navigation assertions (47/49 passed).
The baseline remained on an empty workspace with Overview rather than selecting
the surviving application; code inspection also found that the old maximized-close
path could reorder workspace 1 before considering later occupied workspaces.

Final JavaScript regression results: 124/124 passed. Python packaging tests: 17/17
passed, including fresh archive/source parity. Syntax checks passed for 44 tracked
JavaScript and six Python files. The single ZIP was rebuilt. Native tests use a
private GNOME 51 Wayland session and `Meta.Window.delete()` on real GTK windows;
the physical Ctrl+Shift+W shortcut still needs confirmation in a normal session.
The user's running extension and settings were not changed by these checks.

Both final two-monitor configurations passed 49/49 native assertions with no
JavaScript errors in their Shell logs: workspaces on the primary monitor only,
and workspaces on all monitors. Reports are
`/tmp/deskspace-close-focus-primary-verified.json` and
`/tmp/deskspace-close-focus-all-verified.json`. The earlier all-monitor run passed
its assertions but logged the positioning timer error; the final runs include
the timer correction. `git diff --check` passed.

## Daily-use lifecycle logging

With `debug-logging` enabled, unexpected desktop-process exits write one journal warning with the exit status
or terminating signal, elapsed runtime, startup readiness, and whether/when Shell will
restart the process. The six-second startup watchdog also logs why it forces an exit.
The switch defaults to false and takes effect immediately. Intentional shutdowns
stay quiet even with logging enabled. Restart policy and startup timing are unchanged.
No file names, desktop contents, or file-operation details are added to these messages.

Verification for this logging change: 117/117 JavaScript regression tests and 17/17
Python packaging tests passed; syntax checks passed for 44 tracked JavaScript files
(including the CommonJS test suite) and six Python files. The ZIP was rebuilt with
`./export-zip.sh --replace`; archive/source parity checks and `git diff --check` passed.
Focused assertions cover both restart delays, watchdog signal reporting, stopped
startup retries, silence after intentional shutdown, and switching diagnostics on
after launch. Native GNOME integration
and live-session journal checks were not rerun for this change. These results do not
mean the new code is loaded in a running Shell session. A private, memory-backed
GSettings check verifies that a fresh installation defaults to false and can be
toggled to true.

The tested source layout was then installed locally with `./local_install.sh` after
disabling Deskspace. The installed `debug-logging` value was verified as false, set
to true for this user's trial, and read back as true. The packaged default remains
false. A logout/login and re-enable are required to load the updated Shell code;
no live-session crash or watchdog was deliberately triggered.

During normal use, note the time when something goes wrong. After installing the
updated extension and enabling diagnostics as described in CONTRIBUTING.md, inspect nearby journal entries with
`journalctl --user --since '10 minutes ago' --grep='Deskspace' --no-pager`.
Include the exit/timeout messages and surrounding existing application output when
reporting a failure. Before sharing logs, check that surrounding output doesn't
include private paths or file names.

## Release stabilization

Two startup deficiencies were reproduced and corrected:

- Registration called synchronous `make_directory_with_parents()` before yielding to
  Shell. It now uses cancellable asynchronous Gio directory creation, creates missing
  parents only when needed, and reports the failing directory/operation. Existing
  descriptors are still preserved by the exclusive copy. Parent creation has a bounded
  retry; if directory creation fails or is canceled, registration does not proceed to
  the copy or schedule a launch retry.
- A startup watchdog kill, or a clean exit before readiness, could enter an endless
  restart loop. Every exit before startup acknowledgement/ownership now stops with a
  diagnostic. A later enable can retry; ordinary post-startup crash recovery is retained.

The existing 109 JavaScript and 14 Python tests passed before edits. Added registration
regressions failed against the synchronous implementation; the new startup-watchdog
regression failed against the old restart condition. Final results after the fixes:

| Check | Result |
| --- | --- |
| JavaScript regression suite | 114/114 passed |
| Python packaging/installer/Gio suite | 17/17 passed |
| JavaScript syntax | 43 files passed |
| Python syntax | 6 files passed |
| Two monitors, workspaces on primary only | 47/47 native assertions passed |
| Two monitors, workspaces on all monitors | 47/47 native assertions passed |
| Fresh ZIP build and archive checks | Passed |
| Clean GNOME Extensions ZIP installation and update | Passed in private XDG directories |
| `git diff --check` | Passed |

Native checks exercise the fresh private installation, first enable, disable during
registration, three rapid disable/re-enable cycles before GTK readiness, child exit,
closed output pipes, canceled launch requests, removed watchdogs, a real startup
watchdog failure without retries, and recovery on the next enable. The slow-start test
changes only the disposable installed entry point and restores its original bytes and
mode in `finally`. The existing workspace, identity/Alt-Tab, dock, fade, Overview,
Nautilus, multi-monitor, two-column preferences, and real rename/copy checks still pass.

Registration error, timeout, cancellation, and late-completion behavior have focused
model coverage. Actual GJS/Gio tests cover nested directories, cancellation, a blocked
application-directory path, a valid customized descriptor, missing/incompatible bundle
manifests, missing/non-executable entry points, and recovery after repairing the files.
The isolated CLI installation test compiles the local schema and verifies that a forced
ZIP update preserves both a nondefault fade value and the start-on-desktop preference.
Preferences opening while the desktop is disabled remains a native assertion.

The upload archive includes current application modules, entry-point permissions,
identity/schema XML, all 30 translation catalogs, icons, and CSS. Relative ESM imports
resolve within the archive; source bytes match the checkout. Tests, installers, temporary
files, obsolete split-install payloads, and `gschemas.compiled` are excluded. Tests use
private settings and Desktop files; the user's installed extension/settings were not changed.

Commands executed:

```bash
node --experimental-vm-modules tests/workspaces.test.cjs
./export-zip.sh --replace
python3 -B -m unittest discover -s tests -p 'test_packaging.py'
```

The existing native runner was also invoked in both two-monitor configurations, using
its private-session setup, with JSON reports at
`/tmp/deskspace-stabilization-cgs9t33l/native-primary.json` and `native-all.json`.
The same directory retains baseline/regression logs, build logs, and exact pre-edit
snapshots. No test was skipped. Build discovery still reports unavailable optional
pkg-config/CMake tooling for gio-2.0; the build and native GI runtime passed. Private
sessions still log missing portal/PipeWire/authentication services, Adw introspection
fallbacks, bad-serial window pings, and Shell teardown assertions. The one expected
Deskspace startup error per native run comes from the deliberate watchdog test. There
were no unhandled JavaScript errors in those native logs. The earlier test-filesystem
trash limitation is unchanged; this task does not claim interactive trash verification.

### Remaining manual release checklist

- In a normal Wayland login, enable/disable Deskspace, then log out/in after updating;
  verify startup choice, recovery, and preferences retain their values.
- Use physical Alt-Tab, keyboard workspace shortcuts, and touchpad gestures, including
  interrupted transitions; check Overview, dock visibility, and fade appearance.
- Hotplug real monitors, change primary display and mixed scaling/layouts, and exercise
  fixed workspaces as well as both supported monitor-workspace configurations.
- With disposable files, verify drag/drop, clipboard, rename during directory changes,
  trash/undo, archives, thumbnails, and spatial positions across a session restart.
- Confirm audible attention notifications, muted fallback, notification history, and
  settings layout at normal and small display sizes.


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
