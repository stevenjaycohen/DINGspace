# Flowspace validation — 2026-12-03

Forked locally from Deskspace commit `7bf3d781`, preserving its Git history.
The parent Deskspace checkout and installed extension were not modified.

Commands run:

```bash
python3 -B build.py
node --experimental-vm-modules tests/behaviors.test.cjs
git diff --check
```

Results:

- ZIP build passed, including strict GSettings XML validation.
- 20/20 model tests passed. Coverage includes maximize/restore in both monitor
  workspace modes, Files following ordinary application rules, fullscreen/restore,
  startup deferral, cancellation of delayed work, independent preference toggles,
  standalone-extension precedence, empty-workspace Overview and stage grabs,
  attention notification preservation, sound failure fallback, and preferences
  construction with exactly three switches.
- Node syntax checks passed for five runtime JavaScript modules and the model
  suite; Python AST parsing passed for the builder.
- ZIP inspection passed: nine files, correct Flowspace UUID and schema, exactly
  three boolean settings, all archive contents matching source. No application,
  desktop descriptor, compiled schema cache, tests or build tools are included.
- `git diff --check` passed. Flowspace was subsequently installed locally and
  saved and pushed as Deskspace's `flowspace` branch.

The model harness was extracted from Deskspace's existing tests. Desktop-specific
fixtures and assertions were removed; the retained behavior tests execute the
actual Flowspace modules. The bell fallback tests intentionally emit warnings.
Node also reports its experimental VM-module warning.

No native GNOME session tests were run for Flowspace. Before release, check the
actual GNOME 51 preferences dialog, maximize/fullscreen/restore with both monitor
workspace configurations, empty-workspace transitions, audible notifications,
and disable/re-enable. Verify normal login and real monitor changes separately.
Do not enable Deskspace and Flowspace together: their workspace behaviors overlap.

## Submission metadata correction — 2026-12-03

The official GNOME extension anatomy documentation requires a project URL for
extensions.gnome.org submissions. Added the Flowspace branch URL to metadata:
`https://github.com/stevenjaycohen/deskspace/tree/flowspace`.

Rebuilt the ZIP with `python3 -B build.py`; strict schema validation passed.
Inspection of the actual archive confirmed all required metadata, correct schema
identity and path, nine files matching source, ZIP integrity, and no compiled
schema cache, tests or build tools. All 20 model tests passed again, as did
`git diff --check`. Installed the corrected ZIP without changing enabled states
and verified every installed payload file matched it. No native GNOME session
verification or extensions.gnome.org submission was performed.

References consulted with permission:
- https://gjs.guide/extensions/overview/anatomy.html#url
- https://gjs.guide/extensions/review-guidelines/review-guidelines.html

## Main-project transition — 2026-12-03

Flowspace replaces Deskspace in the existing `/home/steven/Projects/deskspace`
working folder. The folder was not renamed or moved. The Flowspace UUID and
schema remain unchanged, preserving its existing settings. The project URL is
now `https://github.com/stevenjaycohen/flowspace`.

The working tree uses standalone Flowspace from commit `e33dd269`; the abandoned
DING/Deskspace integration prototype is excluded. Earlier Deskspace code remains
in Git history, and the nested local Flowspace clone is preserved. Existing
mounted test runtimes are left untouched.

The project has five runtime JavaScript modules, three settings, and one ZIP.
Deskspace's desktop application, packaging tools and runtime modules are removed
from the main working tree. No installed extension or user setting was changed
by this transition.

After the transition, all 20 model tests passed. JavaScript syntax checks passed
for the five runtime modules and model suite; the builder passed Python AST
parsing. The actual nine-file ZIP passed integrity, source-match, project URL,
schema identity/path and three-setting checks, with no desktop application,
compiled schema cache or developer tools included. `git diff --check` passed.
Runtime modules and schema match the previously saved standalone Flowspace
branch exactly. Native GNOME testing remains outstanding.

## Main-project delivery — 2026-12-03

Rebuilt the release ZIP after the complete README rewrite and addition of the
preferences screenshot to the repository. All 20 model tests passed again.
JavaScript/Python syntax checks and `git diff --check` passed. Archive inspection
confirmed required metadata, the new project URL, matching schema identity/path,
three settings, all nine readable payload files, source equality and ZIP integrity.
The ZIP excludes compiled caches, binary executables, tests and developer tools;
the README screenshot remains a repository documentation asset.

Installed the rebuilt ZIP without changing enabled states. Every installed payload
file matched the archive, and the installation's compiled schema was present.
The live Shell reported Flowspace Enabled: Yes / State: ACTIVE. Its cached URL
still showed the earlier branch URL; the installed metadata has the new repository
URL. This was an installation/status check, not a native functionality test.
The local working folder remains `/home/steven/Projects/deskspace`.
