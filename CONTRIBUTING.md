# Contributing to Flowspace

Flowspace contains three optional Shell behaviors. Keep changes focused on those
behaviors and preserve GNOME's ownership of normal workspace navigation.

## Layout

- `extension.js` owns each enable cycle.
- `workspaceBehaviors.js` manages preferences, empty-workspace Overview, and
  handoff to active standalone extensions.
- `maximizeWorkspace.js` handles maximize/fullscreen separation and restoration.
- `windowAttentionBell.js` handles attention alerts without removing notifications.
- `prefs.js` provides the three independent switches.

GTK/libadwaita imports belong only in preferences. The extension runs no subprocess
and has no DING or Deskspace runtime dependency. It targets GNOME Shell 51; the
attention-source adapter uses private Shell details that need checking on upgrades.

## Build

```bash
python3 -B build.py
```

The builder requires Python 3 and `glib-compile-schemas`. It validates the schema
and creates `flowspace@stevenjaycohen.com.zip` from an explicit list of nine files.
The upload includes the schema XML, README and license. Tests, build tools, and
compiled schema caches are excluded. No Meson or translation build is required.

## Test

With Node available:

```bash
node --experimental-vm-modules tests/behaviors.test.cjs
```

These model tests execute the actual JavaScript modules with Shell substitutes.
They do not establish native GNOME behavior. See [tests/VALIDATION.md](tests/VALIDATION.md)
for actual results and remaining interactive checks.

Before release, check preferences, maximize/fullscreen/restore in both monitor
workspace modes, empty-workspace Overview, notification preservation and sound,
and resource cleanup on disable/re-enable. Use a disposable GNOME session for
native tests and avoid changing a user's live settings.

## History

Flowspace replaces Deskspace as the main project. Earlier Deskspace source remains
in Git history. Do not restore its desktop application, Files integration, or
cross-extension desktop hooks as part of routine workflow fixes.
