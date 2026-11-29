# Packaging and integration validation — 2026-11-29

Items 15–18 are implemented. Live integration validation (item 19) remains partial.

## Passed

- 95 JavaScript regression tests and 12 Python installer tests.
- Staged component builds and installation from both release artifacts.
- Migration from the previous published bundle into an isolated prefix, including
  removal of the old bundled app and preservation of the original DING sentinel.
- Customized descriptor preservation, modified-file refusal, payload integrity,
  app-only upgrades, and rollback after schema compilation failure.
- Preferences model checks without a running backend, including dependency errors
  and cancellation when the preferences window is destroyed.
- In an isolated headless GNOME Shell/Mutter 51.0 session with two virtual monitors:
  initial Desktop workspace, primary NORMAL/non-sticky classification, completed
  fade, monitor detection, native Alt-Tab inclusion, and registered app identity.

## Incomplete live checks

The workspace-switch assertion failed because the probe required every secondary
surface to be non-sticky. DINGspace has an explicit inhibition/unmapping workaround
for implicitly sticky secondary-monitor windows. This probe did not establish whether
there was a visible desktop leak; the native assertion needs refinement.

That stopped the live sequence before disabled-extension preferences, disable/re-enable,
Files maximization/fullscreen, ordinary application movement, drag-and-drop, file
operations, thumbnails, spatial persistence, and a fresh login could be verified.

The session also reported that the existing `Meta.Window.unmaximize()` call passes an
argument although GNOME 51 expects none. This remains a follow-up finding.

The headless test used private settings, D-Bus, runtime files, and a project-local test
Desktop. The user's installed extension and normal Desktop were not migrated.
End-user documentation and review preparation remain item 20; these archives should
not be presented as fully live-validated releases yet.
