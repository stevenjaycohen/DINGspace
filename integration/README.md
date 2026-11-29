# Desktop margin integration reference

`desktopIconsIntegration.js` is a GNOME Shell 51 helper for authors of other extensions.
It is not used by the DINGspace GTK application or Shell frontend and is not installed
in either runtime package. It remains here as a reference, with Sergio Costas's original
BSD-1-Clause license and attribution preserved.

If another extension needs to reserve space around Desktop, its author can copy the
helper into that extension and instantiate it from `enable()`:

```js
this._desktopMargins = new DesktopIconsUsableAreaClass(this);
this._desktopMargins.setMargins(-1, 0, 0, 0, 48);
```

Pass the owning `Extension` instance so margins are attributed to its UUID. Negative
monitor indices mean the primary monitor. All dimensions are pixels. `resetMargins()`
clears previous reservations before setting new ones.

In `disable()`, call `this._desktopMargins.destroy()` and set the field to `null`.
Destruction cancels pending updates, disconnects the manager signal, and synchronously
removes that extension's margins without scheduling work after destruction.
