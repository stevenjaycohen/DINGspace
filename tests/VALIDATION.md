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

## Follow-up: Overview selects the previous workspace

User report: navigating right onto an empty workspace opens Overview with the previous
workspace still selected. Expected: Overview opens with the newly selected empty
workspace below the user. No behavior fix has been applied.

Verified code observations:

- `EmptyWorkspaceOverviewBehavior` in `workspaceBehaviors.js` schedules
  `Main.overview.show()` in a GLib idle callback after `active-workspace-changed` or
  `window-left-monitor`. That callback is not tied to completion of the workspace animation.
- Installed GNOME Shell 51 `ui/workspacesView.js` updates Overview's scroll adjustment
  in response to `switch-workspace`. Its `_onScrollAdjustmentChanged()` can activate
  the workspace selected by that adjustment when it differs from the active workspace.
- Shell's window-manager signals include `switch-workspace` and `kill-switch-workspace`,
  but no workspace-animation-completed signal. Mutter's workspace manager also exposes
  `workspace-switched`; its timing has not been established as an animation-completion
  mechanism.

Working hypothesis, not a confirmed diagnosis: opening Overview while workspace state
and its scroll adjustment are out of sync may select/reactivate the previous workspace.
This specific report has not yet been reproduced in the isolated native test session.

When resuming item 19:

1. Reproduce with keyboard navigation and touchpad gestures; record both the active
   Mutter workspace and the workspace displayed in Overview before and after the switch.
2. Establish the actual signal/animation order before selecting an implementation.
   Do not assume `workspace-switched` means the animation has completed.
3. Prefer a supported timing/selection mechanism. Avoid speculative delays, polling,
   or private overrides unless the tradeoffs have been reviewed.
4. Verify rapid back-and-forth navigation, occupied workspaces, closing the last window,
   both monitor workspace modes, and turning the empty-workspace option off.

When resuming item 20, explain the verified behavior plainly: moving to an empty
workspace opens Overview on that empty workspace. Keep this finding unresolved until
the native test confirms that behavior.
